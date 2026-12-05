import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as pdfLib from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createConversionEngine } from "../src/conversion.ts";
import { LAYOUTS } from "../src/geometry.ts";

const options = { layout: LAYOUTS[4], paperMode: "expand" };
const fixture = async (configure = () => {}, dimensions = [100, 200]) => {
  const document = await pdfLib.PDFDocument.create();
  const page = document.addPage(dimensions);
  await configure(page, document);
  return document.save();
};
const load = async (bytes) => {
  const engine = createConversionEngine(pdfLib);
  const metadata = await engine.load(bytes, {
    name: "fixture.pdf",
    size: bytes.length,
  });
  return { engine, metadata };
};
const outputPage = async (result) =>
  (await pdfLib.PDFDocument.load(result.bytes)).getPage(0);

test("PDF layers are rejected before a document can be converted", async () => {
  const name = pdfLib.PDFName.of;
  await assert.rejects(
    load(
      await fixture((page, document) => {
        const layer = document.context.register(
          document.context.obj({
            Type: name("OCG"),
            Name: pdfLib.PDFString.of("Draft"),
          }),
        );
        document.catalog.set(
          name("OCProperties"),
          document.context.obj({
            OCGs: [layer],
            D: { OFF: [layer] },
          }),
        );
        page.drawText("Visible text");
        page.node
          .Resources()
          .set(name("Properties"), document.context.obj({ Draft: layer }));
        page.pushOperators(
          pdfLib.PDFOperator.of("BDC", [name("OC"), name("Draft")]),
        );
        page.drawText("Hidden draft");
        page.pushOperators(pdfLib.PDFOperator.of("EMC"));
      }),
    ),
    /PDFs with layers are not supported/,
  );
});

test("output warns about recoverable artwork when CropBox or TrimBox clips the page", async () => {
  const { engine } = await load(
    await fixture((page, document) => {
      page.drawText("Page one");
      page.setTrimBox(0, 0, 80, 100);
      const second = document.addPage([100, 200]);
      second.drawText("Page two");
      second.setCropBox(0, 0, 80, 100);
    }),
  );
  const warning = /Artwork outside the crop can still be recovered/;
  assert.doesNotMatch(
    (await engine.generate(options)).warnings.join(" "),
    warning,
  );
  for (const settings of [
    { sourceBox: "trim" },
    { mode: "sequence", pageRange: "1-2" },
  ]) {
    const output = await engine.generate({ ...options, ...settings });
    assert.match(output.warnings.join(" "), warning);
  }
});

test("valid blank pages with absent or empty Contents convert successfully", async () => {
  for (const configure of [
    () => {},
    (page, doc) =>
      page.node.set(pdfLib.PDFName.of("Contents"), doc.context.obj([])),
  ]) {
    const { engine } = await load(await fixture(configure));
    const result = await engine.generate(options);
    assert.equal(result.filename, "fixture_4up.pdf");
    assert.deepEqual((await outputPage(result)).getSize(), {
      width: 200,
      height: 400,
    });
  }
});

test("output rotation preserves artwork and aligns all sheet measurements with the displayed PDF", async () => {
  const { engine } = await load(
    await fixture((page) => page.drawText("Rotate me")),
  );
  const settings = {
    ...options,
    quantity: 5,
    marginTopMm: 3,
    marginRightMm: 4,
    marginBottomMm: 5,
    marginLeftMm: 6,
    gapHorizontalMm: 7,
    gapVerticalMm: 8,
    cropMarks: true,
  };
  const original = await engine.generate(settings);
  const margins = original.sheets[0].edges;
  const expectedEdges = [
    [margins.top, margins.right, margins.bottom, margins.left],
    [margins.left, margins.top, margins.right, margins.bottom],
    [margins.bottom, margins.left, margins.top, margins.right],
    [margins.right, margins.bottom, margins.left, margins.top],
  ];
  for (const rotation of [0, 90, 180, 270]) {
    const result = await engine.generate({
      ...settings,
      outputRotation: rotation,
    });
    const saved = await pdfLib.PDFDocument.load(result.bytes);
    assert.equal(saved.getPageCount(), 2);
    const task = getDocument({ data: result.bytes.slice() });
    try {
      const document = await task.promise;
      for (const [index, sheet] of result.sheets.entries()) {
        assert.equal(saved.getPage(index).getRotation().angle, rotation);
        const page = await document.getPage(index + 1);
        const viewport = page.getViewport({ scale: 1 });
        assert.equal(sheet.outputWidth, viewport.width);
        assert.equal(sheet.outputHeight, viewport.height);
        assert.deepEqual(sheet.scales, original.sheets[index].scales);
        assert.deepEqual(sheet.sourcePages, original.sheets[index].sourcePages);
        for (const [slot, box] of sheet.boxes.entries()) {
          const source = original.sheets[index].boxes[slot];
          const [a, b, c, d, e, f] = viewport.transform;
          const transform = (x, y) => [a * x + c * y + e, b * x + d * y + f];
          const rect = [
            ...transform(source.x, source.y),
            ...transform(source.x + source.width, source.y + source.height),
          ];
          const expected = {
            x: Math.min(rect[0], rect[2]),
            y: viewport.height - Math.max(rect[1], rect[3]),
            width: Math.abs(rect[2] - rect[0]),
            height: Math.abs(rect[3] - rect[1]),
          };
          for (const key of ["x", "y", "width", "height"])
            assert.ok(Math.abs(box[key] - expected[key]) < 1e-8);
        }
        const { top, right, bottom, left, horizontal, vertical } = sheet.edges;
        assert.deepEqual(
          [top, right, bottom, left],
          expectedEdges[rotation / 90],
        );
        assert.equal(
          horizontal,
          rotation % 180 ? margins.vertical : margins.horizontal,
        );
        assert.equal(
          vertical,
          rotation % 180 ? margins.horizontal : margins.vertical,
        );
      }
    } finally {
      await task.destroy();
    }
  }
  await assert.rejects(
    engine.generate({ ...settings, outputRotation: 45 }),
    /output rotation/,
  );
});

test("CropBox clipping, UserUnit and rotation survive actual PDF serialisation", async () => {
  for (const rotation of [0, 90, 180, 270]) {
    const { engine, metadata } = await load(
      await fixture((page) => {
        page.drawText("Hello", { x: 10, y: 20, size: 10 });
        page.setCropBox(-50, -50, 200, 300);
        page.setRotation(pdfLib.degrees(rotation));
        page.node.set(pdfLib.PDFName.of("UserUnit"), pdfLib.PDFNumber.of(2));
      }),
    );
    assert.deepEqual(metadata.cropBox, { x: 0, y: 0, width: 100, height: 200 });
    const result = await engine.generate(options);
    assert.deepEqual(
      (await outputPage(result)).getSize(),
      rotation % 180
        ? { width: 800, height: 400 }
        : { width: 400, height: 800 },
    );
    // Independently parse the result with PDF.js. Every copied text transform
    // must have doubled glyph scale, and there must be exactly four copies.
    const task = getDocument({
      data: result.bytes.slice(),
      stopAtErrors: true,
      standardFontDataUrl: fileURLToPath(
        new URL("../node_modules/pdfjs-dist/standard_fonts/", import.meta.url),
      ).replaceAll("\\", "/"),
    });
    try {
      const pdf = await task.promise;
      const text = await (await pdf.getPage(1)).getTextContent();
      const copies = text.items.filter((item) => item.str === "Hello");
      assert.equal(copies.length, 4);
      for (const copy of copies) {
        assert.ok(
          Math.abs(Math.hypot(copy.transform[0], copy.transform[1]) - 20) <
            1e-6,
        );
      }
    } finally {
      await task.destroy();
    }
  }
});

test("oversized expansion preserves the source for source-page-size recovery", async () => {
  const { engine } = await load(await fixture(() => {}, [8000, 8000]));
  await assert.rejects(engine.generate(options), /5,080 mm/);
  assert.deepEqual(
    (
      await outputPage(await engine.generate({ ...options, paperMode: "same" }))
    ).getSize(),
    { width: 8000, height: 8000 },
  );
});

test("margins and gutters enlarge expanded sheets without changing copy scale", async () => {
  const { engine } = await load(
    await fixture((page) => page.drawText("Spacing", { size: 10 })),
  );
  const result = await engine.generate({
    ...options,
    marginMm: 25.4,
    gutterMm: 12.7,
  });
  assert.deepEqual((await outputPage(result)).getSize(), {
    width: 380,
    height: 580,
  });
  await assert.rejects(
    engine.generate({ ...options, paperMode: "same", marginMm: 100 }),
    /no space/,
  );
  await assert.rejects(
    engine.generate({ ...options, gutterMm: -1 }),
    /between 0 and 100/,
  );
});

test("invalid geometry, units and rotation are rejected", async () => {
  for (const configure of [
    (page) => page.setCropBox(200, 0, 10, 10),
    (page) =>
      page.node.set(pdfLib.PDFName.of("UserUnit"), pdfLib.PDFNumber.of(0)),
    (page) =>
      page.node.set(pdfLib.PDFName.of("Rotate"), pdfLib.PDFNumber.of(45)),
  ])
    await assert.rejects(load(await fixture(configure)));
  await assert.rejects(
    load(new TextEncoder().encode("%PDF-1.7\nnot a PDF")),
    /could not be parsed|no pages/,
  );
});

test("annotations and form fields generate a persistent source warning", async () => {
  const { engine, metadata } = await load(
    await fixture((page, doc) => {
      const field = doc.getForm().createTextField("name");
      field.setText("Important value");
      field.addToPage(page, { x: 10, y: 20, width: 80, height: 20 });
    }),
  );
  assert.match(
    metadata.warnings.join(" "),
    /appearances, values and links are not copied/,
  );
  const result = await engine.generate(options);
  assert.equal((await outputPage(result)).node.Annots()?.size() ?? 0, 0);
});

test("a bounded complex content fixture can be converted repeatedly", {
  timeout: 10_000,
}, async () => {
  const { engine } = await load(
    await fixture((page) => {
      for (let i = 0; i < 2000; i++)
        page.drawRectangle({ x: i % 100, y: i % 200, width: 1, height: 1 });
    }),
  );
  for (const layout of [LAYOUTS[16], LAYOUTS[2], LAYOUTS[9]]) {
    const result = await engine.generate({ layout, paperMode: "same" });
    assert.equal(
      (await pdfLib.PDFDocument.load(result.bytes)).getPageCount(),
      1,
    );
    assert.ok(result.bytes.length < 1_000_000);
  }
});

test("page transparency groups preserve indirect colour spaces across repeated conversions", async () => {
  const { engine } = await load(
    await fixture((page, doc) => {
      page.drawRectangle({ width: 70, height: 70, opacity: 0.5 });
      page.drawRectangle({ x: 30, y: 30, width: 70, height: 70, opacity: 0.5 });
      const colourSpace = doc.context.register(
        doc.context.obj(["CalRGB", { WhitePoint: [0.9505, 1, 1.089] }]),
      );
      const group = doc.context.register(
        doc.context.obj({
          Type: "Group",
          S: "Transparency",
          CS: colourSpace,
          I: true,
          K: true,
        }),
      );
      page.node.set(pdfLib.PDFName.of("Group"), group);
    }),
  );
  for (const layout of [LAYOUTS[4], LAYOUTS[2]]) {
    const result = await engine.generate({ ...options, layout });
    const document = await pdfLib.PDFDocument.load(result.bytes);
    const forms = document.context
      .enumerateIndirectObjects()
      .filter(
        ([, object]) =>
          object instanceof pdfLib.PDFRawStream &&
          object.dict.get(pdfLib.PDFName.of("Subtype"))?.toString() === "/Form",
      );
    assert.equal(forms.length, 1);
    const group = forms[0][1].dict.lookup(
      pdfLib.PDFName.of("Group"),
      pdfLib.PDFDict,
    );
    assert.equal(
      group.lookup(pdfLib.PDFName.of("S")).toString(),
      "/Transparency",
    );
    assert.equal(group.lookup(pdfLib.PDFName.of("I")).toString(), "true");
    assert.equal(group.lookup(pdfLib.PDFName.of("K")).toString(), "true");
    const colourSpace = group.lookup(pdfLib.PDFName.of("CS"), pdfLib.PDFArray);
    assert.equal(colourSpace.lookup(0).toString(), "/CalRGB");
    assert.equal(
      colourSpace
        .lookup(1, pdfLib.PDFDict)
        .lookup(pdfLib.PDFName.of("WhitePoint"), pdfLib.PDFArray)
        .size(),
      3,
    );
  }
});

test("multi-page selection updates dimensions, content and filenames without reloading", async () => {
  const { engine, metadata } = await load(
    await fixture((page, doc) => {
      page.drawText("First");
      doc.addPage([300, 400]).drawText("Second");
    }),
  );
  assert.equal(metadata.pageCount, 2);
  assert.equal(metadata.pageNumber, 1);
  const next = engine.selectPage(2);
  assert.equal(next.width, 300);
  const result = await engine.generate(options);
  assert.equal(result.filename, "fixture_page2_4up.pdf");
  assert.deepEqual((await outputPage(result)).getSize(), {
    width: 600,
    height: 800,
  });
  assert.throws(() => engine.selectPage(3), /page number/);
  assert.throws(() => engine.selectPage(1.5), /page number/);
  assert.equal(engine.selectPage(1).width, 100);
});

test("custom grids, fixed paper, exact dimensions and crop marks combine in real PDF output", async () => {
  const pointsPerMm = 72 / 25.4;
  const { engine } = await load(
    await fixture(
      (page) => page.drawText("Ticket", { x: 10, y: 20, size: 10 }),
      [90 * pointsPerMm, 50 * pointsPerMm],
    ),
  );
  const result = await engine.generate({
    layout: { columns: 2, rows: 3, copies: 6, custom: true },
    paperMode: "a4",
    scaleMode: "dimensions",
    copyWidthMm: 90,
    copyHeightMm: 50,
    cropMarks: true,
  });
  const page = await outputPage(result);
  assert.ok(
    Math.abs(Math.min(page.getWidth(), page.getHeight()) - 210 * pointsPerMm) <
      1e-8,
  );
  assert.ok(
    Math.abs(Math.max(page.getWidth(), page.getHeight()) - 297 * pointsPerMm) <
      1e-8,
  );
  const task = getDocument({
    data: result.bytes.slice(),
    standardFontDataUrl: fileURLToPath(
      new URL("../node_modules/pdfjs-dist/standard_fonts/", import.meta.url),
    ).replaceAll("\\", "/"),
  });
  try {
    const document = await task.promise;
    const content = await (await document.getPage(1)).getTextContent();
    const tickets = content.items.filter((item) => item.str === "Ticket");
    assert.equal(tickets.length, 6);
    for (const ticket of tickets) assert.equal(ticket.transform[0], 10);
  } finally {
    await task.destroy();
  }
});

test("sequential pages share fonts and images while preserving blanks and repeated selections", async () => {
  const source = await pdfLib.PDFDocument.create();
  const font = await source.embedFont(pdfLib.StandardFonts.Helvetica);
  const image = await source.embedPng(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  for (let index = 0; index < 20; index++) {
    const page = source.addPage([100, 200]);
    page.drawText(`Page ${index + 1}`, { font, size: 10 });
    page.drawImage(image, { x: 10, y: 10, width: 20, height: 20 });
  }
  source.addPage([100, 200]);
  const { engine } = await load(await source.save());
  const result = await engine.generate({
    ...options,
    mode: "sequence",
    pageRange: "1-21, 1",
  });
  const document = await pdfLib.PDFDocument.load(result.bytes);
  const objects = document.context.enumerateIndirectObjects();
  const fonts = objects.filter(
    ([, object]) =>
      object instanceof pdfLib.PDFDict &&
      object.get(pdfLib.PDFName.of("Type")) === pdfLib.PDFName.of("Font"),
  );
  const streams = objects.filter(
    ([, object]) => object instanceof pdfLib.PDFRawStream,
  );
  const forms = streams.filter(
    ([, object]) =>
      object.dict.get(pdfLib.PDFName.of("Subtype")) ===
      pdfLib.PDFName.of("Form"),
  );
  assert.equal(fonts.length, 1);
  assert.equal(forms.length, 20);
  const imageRefs = forms.map(([, form]) => {
    const resources = form.dict.lookup(
      pdfLib.PDFName.of("Resources"),
      pdfLib.PDFDict,
    );
    return resources
      .lookup(pdfLib.PDFName.of("XObject"), pdfLib.PDFDict)
      .values()[0]
      .toString();
  });
  assert.equal(new Set(imageRefs).size, 1);
  assert.deepEqual(
    result.sheets.flatMap((sheet) => sheet.sourcePages),
    [...Array.from({ length: 21 }, (_, index) => index + 1), 1],
  );
  assert.equal(document.getPageCount(), 6);
});

test("crop mark choices preserve scale in saved repeat and mixed-page PDFs", async () => {
  const mm = 72 / 25.4;
  const bytes = await fixture(
    (page, document) => {
      page.drawText("First");
      document.addPage([180 * mm, 240 * mm]).drawText("Second");
    },
    [210 * mm, 297 * mm],
  );
  const { engine } = await load(bytes);
  for (const mode of ["repeat", "sequence"]) {
    const settings = { layout: LAYOUTS[4], paperMode: "a4", mode };
    const baseline = await engine.generate(settings);
    for (const cropMarksToEdge of [false, true]) {
      const result = await engine.generate({
        ...settings,
        cropMarks: true,
        cropMarkBehaviour: "expand",
        cropMarksToEdge,
      });
      const saved = await outputPage(result);
      assert.ok(Math.abs(saved.getWidth() / mm - 230) < 1e-9);
      assert.ok(Math.abs(saved.getHeight() / mm - 317) < 1e-9);
      assert.deepEqual(result.sheets[0].scales, baseline.sheets[0].scales);
      assert.deepEqual(
        result.sheets[0].boxes.map((box) => [box.width, box.height]),
        baseline.sheets[0].boxes.map((box) => [box.width, box.height]),
      );
      const streams = saved.node.Contents();
      const stream = streams.lookup(0, pdfLib.PDFRawStream);
      const drawing = new TextDecoder().decode(
        pdfLib.decodePDFRawStream(stream).decode(),
      );
      assert.ok(drawing.includes("0.25 w"));
      if (cropMarksToEdge) assert.match(drawing, /(?:^|\n)0 [\d.]+ l/);
    }
  }
});

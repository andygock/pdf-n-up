import type * as PDFLib from "pdf-lib";
import type { PDFDocument, PDFPage } from "pdf-lib";
import {
  assertCompatibleOutputSize,
  expandBox,
  getArtworkBox,
  getCopyBoxes,
  getCropMarkLines,
  getOutputGeometry,
  getRotatedDrawOptions,
  getSpacing,
  getTrimOffset,
  getVisiblePageGeometry,
  makeOutputFilename,
  resolveCopyDimensions,
  resolveSourceGeometry,
} from "./geometry.ts";
import {
  fitPageToCell,
  getCellBoxes,
  getRepeatCount,
  MAX_OUTPUT_SHEETS,
  parsePageRange,
} from "./imposition.ts";
import { stripJpegMetadata } from "./jpeg.ts";
import { rotateOutputSheet } from "./output-rotation.ts";
import { getSourceFormat, hasImageSignature } from "./source-format.ts";
import type {
  ConversionOptions,
  ConversionResult,
  FileMetadata,
  OutputSheet,
  PageBox,
  SourceMetadata,
} from "./types.ts";

// The browser runs this engine only inside a terminable worker. Accepting the
// library explicitly also lets Node tests exercise the same PDF pipeline.
export const createConversionEngine = (pdfLib: typeof PDFLib) => {
  let source:
    | (SourceMetadata & { page: PDFPage; document: PDFDocument })
    | null = null;

  const selectPage = (
    document: PDFDocument,
    { name, size }: FileMetadata,
    pageNumber: number,
    retain = true,
  ): SourceMetadata => {
    if (
      !Number.isInteger(pageNumber) ||
      pageNumber < 1 ||
      pageNumber > document.getPageCount()
    )
      throw new Error("Choose a page number within the document.");
    const page = document.getPage(pageNumber - 1);
    const unit =
      page.node
        .lookupMaybe(pdfLib.PDFName.of("UserUnit"), pdfLib.PDFNumber)
        ?.asNumber() ?? 1;
    const geometry = getVisiblePageGeometry(
      page.getCropBox(),
      page.getRotation().angle,
      page.getMediaBox(),
      unit,
    );
    const warnings: string[] = [];
    let trim = geometry;
    let bleed = geometry;
    try {
      trim = getVisiblePageGeometry(
        page.getTrimBox(),
        geometry.rotation,
        geometry.cropBox,
        unit,
      );
      bleed = getVisiblePageGeometry(
        page.getBleedBox(),
        geometry.rotation,
        page.getMediaBox(),
        unit,
      );
    } catch {
      trim = geometry;
      bleed = geometry;
      warnings.push(
        "Invalid source TrimBox or BleedBox; using the visible page area instead.",
      );
    }
    if (
      page.node.Annots()?.size() ||
      document.catalog.has(pdfLib.PDFName.of("AcroForm"))
    ) {
      warnings.push(
        "This PDF contains annotations or form fields. Their appearances, values and links are not copied; flatten them in a PDF editor first if they must appear in print.",
      );
    }
    const metadata = {
      name,
      size,
      pageCount: document.getPageCount(),
      pageNumber,
      ...geometry,
      trimBox: trim.cropBox,
      bleedBox: bleed.cropBox,
      trimWidth: trim.width,
      trimHeight: trim.height,
      warnings,
    };
    // Output compatibility belongs to generate(), so changing paper mode can
    // recover from an oversized layout without selecting the source again.
    if (retain) source = { page, document, ...metadata };
    return metadata;
  };

  return {
    async load(
      bytes: Uint8Array,
      { name, size }: FileMetadata,
    ): Promise<SourceMetadata> {
      source = null;
      const format = getSourceFormat(name);
      if (format === "png" || format === "jpeg") {
        try {
          if (!hasImageSignature(bytes, format))
            throw new Error("Invalid image header.");
          const document = await pdfLib.PDFDocument.create();
          const image = await (format === "png"
            ? document.embedPng(bytes)
            : document.embedJpg(stripJpegMetadata(bytes)));
          // Raster files have no reliable physical page size. Use 96 pixels
          // per inch; existing copy dimensions can override this print size.
          const width = image.width * (72 / 96);
          const height = image.height * (72 / 96);
          if (
            ![width, height].every(
              (value) => Number.isFinite(value) && value > 0,
            )
          )
            throw new Error("Invalid image dimensions.");
          document.addPage([width, height]).drawImage(image, {
            x: 0,
            y: 0,
            width,
            height,
          });
          // The source is copied directly without saving it first. Materialise
          // image streams before the page copier follows their references.
          await image.embed();
          return selectPage(document, { name, size }, 1);
        } catch (error) {
          throw new Error(
            "The image could not be parsed. It may be damaged or unsupported.",
            { cause: error },
          );
        }
      }
      let document: PDFDocument;
      let pageCount: number;
      try {
        document = await pdfLib.PDFDocument.load(bytes, {
          ignoreEncryption: false,
          updateMetadata: false,
          throwOnInvalidObject: true,
        });
        // pdf-lib resolves some damaged documents before their page tree is
        // traversed. Treat deferred structural failures as parse failures too.
        pageCount = document.getPageCount();
      } catch (error) {
        throw new Error(
          /encrypt|password/i.test(
            error instanceof Error ? error.message : String(error),
          )
            ? "Password-protected or encrypted PDFs are not supported."
            : "The PDF could not be parsed. It may be damaged or unsupported.",
          { cause: error },
        );
      }
      if (!pageCount) throw new Error("The PDF contains no pages.");
      if (document.catalog.has(pdfLib.PDFName.of("OCProperties")))
        throw new Error(
          "PDFs with layers are not supported. Export a flattened copy with only the intended layers visible, then select it here.",
        );
      return selectPage(document, { name, size }, 1);
    },

    selectPage(pageNumber: number): SourceMetadata {
      if (!source) throw new Error("Select a PDF before choosing a page.");
      return selectPage(source.document, source, pageNumber);
    },

    async generate(options: ConversionOptions): Promise<ConversionResult> {
      if (!source) throw new Error("Select a PDF or image before converting.");
      const original = source;
      const outputRotation = options.outputRotation ?? 0;
      if (![0, 90, 180, 270].includes(outputRotation))
        throw new Error(
          "Choose an output rotation of 0, 90, 180 or 270 degrees.",
        );
      if (
        options.mode !== undefined &&
        !["repeat", "sequence"].includes(options.mode)
      )
        throw new Error("Invalid page arrangement mode.");
      if (
        options.pageOrder !== undefined &&
        !["rows", "columns"].includes(options.pageOrder)
      )
        throw new Error("Invalid page order.");
      const sequence = options.mode === "sequence";
      const selectedPages = sequence
        ? parsePageRange(options.pageRange ?? "", original.pageCount)
        : [original.pageNumber];
      const visibleReference = sequence
        ? selectPage(original.document, original, selectedPages[0], false)
        : original;
      const reference = resolveSourceGeometry(
        visibleReference,
        options.sourceBox,
      );
      const layoutOptions = resolveCopyDimensions(options, reference);
      const geometry = getOutputGeometry({ ...reference, ...layoutOptions });
      const { outputWidth, outputHeight, scale, layout, rotation } = geometry;
      assertCompatibleOutputSize(geometry);
      const { copies } = layout;
      const pageNumbers = sequence
        ? selectedPages
        : Array.from(
            {
              length: getRepeatCount(
                options.quantity,
                copies,
                options.fillLastSheet,
              ),
            },
            () => original.pageNumber,
          );
      if (Math.ceil(pageNumbers.length / copies) > MAX_OUTPUT_SHEETS)
        throw new Error(
          "Output is limited to 1,000 sheets. Select fewer pages or more copies per sheet.",
        );
      const baseFilename = makeOutputFilename(
        sequence
          ? `${original.name.replace(/\.(?:pdf|jpe?g|png)$/i, "")}_pages.pdf`
          : original.pageCount > 1
            ? `${original.name.replace(/\.(?:pdf|jpe?g|png)$/i, "")}_page${original.pageNumber}.pdf`
            : original.name.replace(/\.(?:jpe?g|png)$/i, ".pdf"),
        copies,
      );
      const filename =
        !sequence && options.quantity !== undefined
          ? baseFilename.replace(/\.pdf$/i, `_qty${pageNumbers.length}.pdf`)
          : baseFilename;
      const output = await pdfLib.PDFDocument.create();
      output.setTitle(filename.replace(/\.pdf$/i, ""));
      output.setSubject(`${copies}-up PDF layout`);
      output.setCreator("PDF N-up browser application");
      output.setProducer("pdf-lib");
      const sheets: OutputSheet[] = [];
      const warnings = new Set<string>();
      const cells = getCellBoxes(geometry, options);
      const repeatBoxes = sequence
        ? []
        : getCopyBoxes({ ...reference, ...layoutOptions });
      const embeddedPages = new Map<number, PDFLib.PDFEmbeddedPage | null>();
      const pageInfo = new Map<number, SourceMetadata>();
      const artworkBoxes = new Map<number, PageBox>();
      const entries = [...new Set(pageNumbers)].flatMap((pageNumber) => {
        const metadata = resolveSourceGeometry(
          selectPage(original.document, original, pageNumber, false),
          options.sourceBox,
        );
        pageInfo.set(pageNumber, metadata);
        let pageScale = scale;
        if (sequence && options.bleedMm) {
          try {
            pageScale = fitPageToCell(
              metadata,
              cells[0],
              options,
              rotation,
            ).scale;
          } catch (error) {
            throw new Error(
              `Source page ${pageNumber}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
        const requestedBleed =
          ((options.bleedMm ?? 0) * 72) / 25.4 / pageScale / metadata.userUnit;
        const artwork = getArtworkBox(
          metadata.cropBox,
          metadata.bleedBox ?? metadata.cropBox,
          requestedBleed,
        );
        artworkBoxes.set(pageNumber, artwork);
        if (
          requestedBleed > 0 &&
          (artwork.x > metadata.cropBox.x - requestedBleed + 1e-7 ||
            artwork.y > metadata.cropBox.y - requestedBleed + 1e-7 ||
            artwork.x + artwork.width <
              metadata.cropBox.x +
                metadata.cropBox.width +
                requestedBleed -
                1e-7 ||
            artwork.y + artwork.height <
              metadata.cropBox.y +
                metadata.cropBox.height +
                requestedBleed -
                1e-7)
        )
          warnings.add(
            `Source page ${pageNumber} has insufficient available bleed for the requested ${options.bleedMm} mm. Visible bleed is limited to existing artwork within its BleedBox and MediaBox.`,
          );
        const page = original.document.getPage(pageNumber - 1);
        // Missing /Contents is valid for a blank PDF page. Avoid asking pdf-lib
        // to embed it: there is no visual content to repeat.
        const contents = page.node.Contents();
        if (
          !contents ||
          (contents instanceof pdfLib.PDFArray && contents.size() === 0)
        ) {
          embeddedPages.set(pageNumber, null);
          return [];
        }
        const media = page.getMediaBox();
        if (
          artwork.x > media.x ||
          artwork.y > media.y ||
          artwork.x + artwork.width < media.x + media.width ||
          artwork.y + artwork.height < media.y + media.height
        )
          warnings.add(
            "Artwork outside the crop can still be recovered from the exported PDF. Remove sensitive content in a PDF editor before sharing.",
          );
        return [{ pageNumber, page, cropBox: artwork }];
      });
      // One embedding call shares pdf-lib's resource copier across source pages,
      // so common fonts and images are copied only once into the output.
      const embedded = await output.embedPages(
        entries.map(({ page }) => page),
        entries.map(({ cropBox: { x, y, width, height } }) => ({
          left: x,
          bottom: y,
          right: x + width,
          top: y + height,
        })),
      );
      const groupCopier = pdfLib.PDFObjectCopier.for(
        original.document.context,
        output.context,
      );
      for (const [index, entry] of entries.entries()) {
        const formPage = embedded[index];
        const group = entry.page.node.get(pdfLib.PDFName.of("Group"));
        if (group) {
          // pdf-lib omits page transparency groups when creating Form XObjects.
          // Materialise the form before restoring the group, copying indirect
          // colour-space references into the destination document as well.
          await formPage.embed();
          const form = output.context.lookup(formPage.ref, pdfLib.PDFStream);
          form.dict.set(pdfLib.PDFName.of("Group"), groupCopier.copy(group));
        }
        embeddedPages.set(entry.pageNumber, formPage);
      }
      for (let offset = 0; offset < pageNumbers.length; offset += copies) {
        const outputPage = output.addPage([outputWidth, outputHeight]);
        const sheet: OutputSheet = {
          outputWidth,
          outputHeight,
          ...getSpacing(options),
          boxes: [],
          ...(options.bleedMm ? { bleedBoxes: [] } : {}),
          scales: [],
          sourcePages: [],
          capacity: copies,
        };
        for (
          let slot = 0;
          slot < copies && offset + slot < pageNumbers.length;
          slot++
        ) {
          const pageNumber = pageNumbers[offset + slot];
          const metadata = pageInfo.get(pageNumber);
          if (!metadata)
            throw new Error("Selected page metadata is unavailable.");
          for (const warning of metadata.warnings) warnings.add(warning);
          let placement: ReturnType<typeof fitPageToCell>;
          try {
            placement = sequence
              ? fitPageToCell(metadata, cells[slot], options, rotation)
              : { scale, box: repeatBoxes[slot] };
          } catch (error) {
            throw new Error(
              `Source page ${pageNumber}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
          const artwork = artworkBoxes.get(pageNumber) ?? metadata.cropBox;
          const { width, height } = artwork;
          const trimOffset = getTrimOffset(
            metadata.cropBox,
            artwork,
            metadata.rotation + rotation,
          );
          const embedded = embeddedPages.get(pageNumber);
          if (embedded) {
            const draw = getRotatedDrawOptions({
              left:
                placement.box.x -
                trimOffset.x * placement.scale * metadata.userUnit,
              bottom:
                placement.box.y -
                trimOffset.y * placement.scale * metadata.userUnit,
              sourceWidth: width,
              sourceHeight: height,
              // Embedded streams retain source units; output pages use points.
              scale: placement.scale * metadata.userUnit,
              rotation: metadata.rotation + rotation,
            });
            outputPage.drawPage(embedded, {
              x: draw.x,
              y: draw.y,
              xScale: draw.xScale,
              yScale: draw.yScale,
              rotate: pdfLib.degrees(draw.degrees),
            });
          }
          sheet.boxes.push(placement.box);
          sheet.bleedBoxes?.push(
            expandBox(placement.box, ((options.bleedMm ?? 0) * 72) / 25.4),
          );
          sheet.scales.push(placement.scale);
          sheet.sourcePages.push(pageNumber);
        }
        if (options.cropMarks) {
          for (const box of sheet.boxes) {
            for (const line of getCropMarkLines(
              box,
              options.cropMarksToEdge
                ? { ...sheet, boxes: sheet.bleedBoxes ?? sheet.boxes }
                : undefined,
              options.bleedMm,
            ))
              outputPage.drawLine({
                ...line,
                thickness: 0.25,
                color: pdfLib.rgb(0, 0, 0),
              });
          }
        }
        if (options.sourceBox === "trim" || options.bleedMm) {
          // A sheet has one PDF box of each kind: envelope all imposed copies.
          const envelope = (boxes: PageBox[]) => {
            const x = Math.min(...boxes.map((box) => box.x));
            const y = Math.min(...boxes.map((box) => box.y));
            return {
              x,
              y,
              width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
              height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
            };
          };
          const trim = envelope(sheet.boxes);
          const bleed = envelope(sheet.bleedBoxes ?? sheet.boxes);
          outputPage.setTrimBox(trim.x, trim.y, trim.width, trim.height);
          outputPage.setBleedBox(bleed.x, bleed.y, bleed.width, bleed.height);
        }
        outputPage.setRotation(pdfLib.degrees(outputRotation));
        sheets.push(rotateOutputSheet(sheet, outputRotation));
      }
      const bytes = await output.save({
        useObjectStreams: true,
        addDefaultPage: false,
        objectsPerTick: 50,
      });
      if (bytes.byteLength > 100_000_000)
        throw new Error(
          "The generated PDF exceeds the 100 MB output limit. Try a simpler source PDF.",
        );
      // pdf-lib serialises into an ordinary ArrayBuffer; its declarations predate
      // TypeScript''s distinction between ordinary and shared typed-array buffers.
      return {
        bytes: bytes as Uint8Array<ArrayBuffer>,
        filename,
        sheets,
        warnings: [...warnings],
      };
    },
  };
};

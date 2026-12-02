/**
 * 学习报告 PDF 生成（纯浏览器端，点击即下载）
 *
 * 为什么不走「打印 → 另存为 PDF」
 * ----------------------------
 * 那要用户自己进打印对话框、选目标、再点保存，三条路径三种操作。
 * HTML 与 Markdown 都是点一下直接落盘，PDF 也应该一样。
 *
 * 为什么是「图片型 PDF」而不是文字型
 * ------------------------------
 * 文字型 PDF 要嵌入中文字体（一个思源黑体就 5~10MB），还要自己实现断行与分页；
 * 图片型 PDF 直接复用浏览器已经渲染好的排版 —— 中文、表格、比例条都不会跑版。
 * 代价是文字不可选，但对「交作业 / 存档」这个场景可以接受。
 *
 * 为什么在 iframe 里渲染
 * --------------------
 * 复用 `buildReportHtml` 那份自包含 HTML（与「导出 HTML」完全同源），
 * 同时把它的 `<style>` 隔离在 iframe 里，不会污染当前页面的样式。
 *
 * 依赖按需加载
 * -----------
 * `html2canvas` 与 `jspdf` 只在点击 PDF 时才 `import()`，不进首屏包。
 */
import { reportFileName } from "@/lib/report-export";

/** 与 A4 等宽的 CSS 像素（96dpi），排版按 1:1 换算到 PDF 点。 */
const CONTENT_WIDTH = 794;
/** PDF 四周留白（pt）。 */
const MARGIN_PT = 24;

interface Drawable {
  canvas: HTMLCanvasElement;
  /** CSS 像素 → canvas 像素的比例（html2canvas 的 scale × 设备像素）。 */
  scale: number;
  /** 可以安全分页的纵向位置（CSS px，元素底边）。 */
  breaks: number[];
}

/** 收集可以在其下方分页的位置（CSS px），避免把一行字切成两半。 */
function collectBreakOffsets(doc: Document): number[] {
  const bodyTop = doc.body.getBoundingClientRect().top;
  const nodes = doc.body.querySelectorAll(
    "header, h2, table, tr, ul, li, footer, .stats, .stat, p",
  );
  const offsets: number[] = [];
  for (const node of Array.from(nodes)) {
    const bottom = node.getBoundingClientRect().bottom - bodyTop;
    if (bottom > 0) offsets.push(bottom);
  }
  return Array.from(new Set(offsets)).sort((a, b) => a - b);
}

async function renderReportCanvas(html: string): Promise<Drawable> {
  const [{ default: html2canvas }] = await Promise.all([import("html2canvas")]);

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: `${CONTENT_WIDTH}px`,
    height: "1200px",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
  });

  const loaded = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error("PDF 渲染超时：导出文档没有在预期时间内加载完成。"));
    }, 10_000);
    frame.addEventListener(
      "load",
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

  frame.srcdoc = html;
  document.body.appendChild(frame);

  try {
    await loaded;
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    if (!doc || !win || !doc.body) {
      throw new Error("PDF 渲染失败：无法访问导出文档。");
    }

    // 页边距由 PDF 排版统一给，文档自身的 padding 会叠加成双倍留白。
    doc.body.style.padding = "0";
    doc.body.style.maxWidth = "none";
    doc.body.style.background = "#ffffff";
    if (doc.fonts) await doc.fonts.ready;

    const fullHeight = Math.max(
      doc.documentElement.scrollHeight,
      doc.body.scrollHeight,
    );
    frame.style.height = `${fullHeight}px`;
    // 高度变化后等两帧，确保布局稳定再截图。
    await new Promise<void>((resolve) => {
      win.requestAnimationFrame(() =>
        win.requestAnimationFrame(() => resolve()),
      );
    });

    const canvas = await html2canvas(doc.body, {
      scale: 2,
      backgroundColor: "#ffffff",
      logging: false,
      width: doc.body.scrollWidth,
      height: fullHeight,
      windowWidth: CONTENT_WIDTH,
      windowHeight: fullHeight,
    });

    return {
      canvas,
      scale: canvas.height / Math.max(fullHeight, 1),
      breaks: collectBreakOffsets(doc),
    };
  } finally {
    frame.remove();
  }
}

/** 把自包含的报告 HTML 渲染成 A4 PDF，返回可直接下载的 Blob。 */
export async function createReportPdf(
  reportHtml: string,
  generatedAt: Date,
): Promise<{ blob: Blob; filename: string }> {
  const [{ jsPDF }, drawable] = await Promise.all([
    import("jspdf"),
    renderReportCanvas(reportHtml),
  ]);

  const pdf = new jsPDF({
    unit: "pt",
    format: "a4",
    orientation: "portrait",
    compress: true,
  });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const imageWidthPt = pageWidth - MARGIN_PT * 2;
  const maxImageHeightPt = pageHeight - MARGIN_PT * 2;

  const { canvas, scale, breaks } = drawable;
  const pxPerPt = canvas.width / imageWidthPt;
  const maxPagePx = maxImageHeightPt * pxPerPt;
  const breakPx = breaks.map((value) => value * scale);

  let offset = 0;
  let pageIndex = 0;
  while (offset < canvas.height - 1) {
    let end = Math.min(offset + maxPagePx, canvas.height);

    // 在「本页还能放下的最后一条元素底边」断页，避免把表格行切成两半；
    // 找不到合适的断点（例如一个超长表格）就按页高硬切。
    if (end < canvas.height) {
      const hardLimit = offset + maxPagePx;
      const softFloor = offset + maxPagePx * 0.55;
      const fitting = breakPx.filter(
        (value) => value <= hardLimit && value >= softFloor,
      );
      if (fitting.length > 0) end = fitting[fitting.length - 1];
    }
    if (end <= offset + 1) end = Math.min(offset + maxPagePx, canvas.height);

    if (pageIndex > 0) pdf.addPage();

    const slice = document.createElement("canvas");
    slice.width = canvas.width;
    slice.height = Math.max(Math.ceil(end - offset), 1);
    const context = slice.getContext("2d");
    if (context) {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, slice.width, slice.height);
      context.drawImage(
        canvas,
        0,
        offset,
        canvas.width,
        slice.height,
        0,
        0,
        canvas.width,
        slice.height,
      );
    }

    const heightPt = Math.min(slice.height / pxPerPt, maxImageHeightPt);
    pdf.addImage(
      slice.toDataURL("image/jpeg", 0.92),
      "JPEG",
      MARGIN_PT,
      MARGIN_PT,
      imageWidthPt,
      heightPt,
    );

    offset = end;
    pageIndex += 1;
  }

  return {
    blob: pdf.output("blob"),
    filename: reportFileName("pdf", generatedAt),
  };
}

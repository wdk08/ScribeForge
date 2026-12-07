import { EditorView } from 'prosemirror-view';
import { editorState } from '../scribeforge/editing.js';
import { createPagination } from '../scribeforge/pagination.js';
import { pageDimensions, styleValue } from '../scribeforge/model.js';
import { proseStyleCSS } from '../scribeforge/formats.js';

// Render the frozen publication snapshot using the same font metrics and page-flow plugin
// as the writing surface. Raster pages preserve installed fonts, colors, and emoji.
export async function createManuscriptPDF(manuscript) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  const { width, height } = pageDimensions(manuscript.settings);
  const pixels = 4 / 3;
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${width * pixels + 40}px;height:${height * pixels + 40}px;border:0;pointer-events:none`;
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
  frame.src = 'about:blank';
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument, settings = manuscript.settings;
  let view;
  try {
    for (const source of document.querySelectorAll('link[rel=stylesheet]')) {
      const link = doc.createElement('link');
      link.rel = 'stylesheet'; link.href = source.href;
      const ready = new Promise((resolve, reject) => { link.onload = resolve; link.onerror = reject; });
      doc.head.append(link); await ready;
    }
    const style = doc.createElement('style');
    style.textContent = `
      html,body {margin:0;background:white;color:#191919;}
      :root {--sf-191919:#191919;--sf-fff:#fff;}
      .document-viewport {padding:0;overflow:visible;width:${width}pt;}
      .prose-paper {margin:0;box-shadow:none;--page-zoom:1;}
      ${proseStyleCSS(settings, '.prose-content > ')}
    `;
    doc.head.append(style);
    const viewport = doc.createElement('div'); viewport.className = 'document-viewport';
    const paper = doc.createElement('div'); paper.className = 'prose-paper';
    paper.style.cssText = `--paper-width:${width}pt;--paper-height:${height}pt;--paper-padding:${settings.top}pt ${settings.right}pt ${settings.bottom}pt ${settings.left}pt;--paper-vertical-padding:${settings.top + settings.bottom}pt;--prose-font:${styleValue('font', settings.font)};--prose-size:${settings.size}pt;--prose-leading:${settings.leading}`;
    viewport.append(paper); doc.body.append(viewport);
    view = new EditorView(paper, {
      state: editorState(manuscript, { getSettings: () => settings }), editable: () => false,
      attributes: { class: 'prose-content' },
    });
    await doc.fonts.ready;
    const pages = createPagination(view, paper)(settings, true).count;
    if (pages > 300) throw new Error('Publication PDFs support up to 300 pages.');
    const pdf = new jsPDF({ unit: 'pt', format: [width, height], orientation: width > height ? 'landscape' : 'portrait', compress: true });
    for (let page = 0; page < pages; page++) {
      const canvas = await html2canvas(paper, {
        backgroundColor: '#ffffff', logging: false, scale: 1.5,
        width: width * pixels, height: height * pixels, x: 0, y: page * (height * pixels + 24),
        windowWidth: width * pixels + 40, windowHeight: height * pixels + 40,
      });
      if (page) pdf.addPage([width, height], width > height ? 'landscape' : 'portrait');
      pdf.addImage(canvas.toDataURL('image/jpeg', .94), 'JPEG', 0, 0, width, height);
      canvas.width = canvas.height = 0;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    const blob = pdf.output('blob');
    if (blob.size > 10_000_000) throw new Error('The publication PDF exceeds the managed 10 MB limit. Local export is available.');
    return { blob, pages };
  } finally { view?.destroy(); frame.remove(); }
}

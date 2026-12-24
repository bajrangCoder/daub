/** The gift page: picture, name and date on a sheet of paper. Sizes are fractions of the page width. */
export const A4 = Math.SQRT2;

export interface PosterLayout {
  art: { x: number; y: number; s: number };
  title: { y: number; size: number };
  line: { y: number; size: number };
}

export function posterLayout(aspect: number, title: string, line: string, ratio = A4): PosterLayout {
  const margin = 0.085;
  const chars = Math.max(1, [...title].length);
  const titleSize = title ? Math.min(0.072, 1.45 / chars) : 0;
  const lineSize = line ? Math.min(0.026, 1.5 / [...line].length) : 0;
  const words = (title ? titleSize * 1.25 : 0) + (line ? lineSize * 1.9 : 0);
  const gap = words ? 0.055 : 0;
  const s = Math.min(ratio - margin * 2 - words - gap, (1 - margin * 2) / aspect);
  const y = Math.max(margin, (ratio - s - gap - words) / 2 - (words ? 0.01 : 0));
  const top = y + s + gap;
  return {
    art: { x: (1 - s * aspect) / 2, y, s },
    title: { y: top + titleSize * 0.62, size: titleSize },
    line: { y: top + words - lineSize * 0.7, size: lineSize },
  };
}

/** One page, exactly the paper's size, holding the finished JPEG. Written by hand: a PDF this simple needs no library. */
export async function pdfOf(jpg: Blob, px: [number, number], mm: [number, number]): Promise<Blob> {
  const [w, h] = mm.map((v) => ((v / 25.4) * 72).toFixed(2));
  const draw = `q ${w} 0 0 ${h} 0 0 cm /P Do Q`;
  const parts: BlobPart[] = [];
  const at: number[] = [];
  let size = 0;
  const put = (p: string | Blob) => {
    parts.push(p);
    size += typeof p === 'string' ? p.length : p.size;
  };
  const obj = (n: number, ...body: (string | Blob)[]) => {
    at[n] = size;
    put(`${n} 0 obj\n`);
    body.forEach(put);
    put('\nendobj\n');
  };
  put('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /P 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${px[0]} /Height ${px[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.size} >>\nstream\n`, jpg, '\nendstream');
  obj(5, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  const xref = size;
  put(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((n) => `${String(at[n]).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

/** Writes the print density into a JPEG's header, so print software picks the right size. */
export async function withDpi(jpg: Blob, dpi: number): Promise<Blob> {
  const head = new Uint8Array(await jpg.slice(0, 20).arrayBuffer());
  if (head[2] !== 0xff || head[3] !== 0xe0) return jpg;
  head[13] = 1;
  head[14] = head[16] = dpi >> 8;
  head[15] = head[17] = dpi & 255;
  return new Blob([head, jpg.slice(20)], { type: 'image/jpeg' });
}

/* Read a picked file and shrink photos to about 300 KB (JPEG, 1600 px long side).
   PDFs are kept as-is up to 4 MB. Returns {buf: ArrayBuffer, mime, name} or {error}. */
const readBuf = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsArrayBuffer(f); });
const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
const toBlob = (c, q) => new Promise(res => c.toBlob(res, 'image/jpeg', q));

export function pickRaw(accept) {
  return new Promise(res => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept;
    let done = false;
    const finish = v => { if (done) return; done = true; window.removeEventListener('focus', onFocus); res(v); };
    const onFocus = () => setTimeout(() => finish(i.files && i.files[0] ? i.files[0] : null), 1000);   // picker cancelled
    i.onchange = () => finish(i.files && i.files[0] ? i.files[0] : null);
    window.addEventListener('focus', onFocus);
    i.click();
  });
}

export async function prepareFile(file) {
  if (!file) return null;
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    if (file.size > 4 * 1048576) return { error: 'That PDF is over 4 MB. Save a smaller copy and try again.' };
    return { buf: await readBuf(file), mime: 'application/pdf', name: file.name };
  }
  if (!/^image\//.test(file.type)) return { error: 'Pick a photo or a PDF.' };
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    const tries = [[1600, 0.82], [1600, 0.7], [1600, 0.6], [1280, 0.6]];
    let blob = null;
    for (const [max, q] of tries) {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      blob = await toBlob(c, q);
      c.width = c.height = 0;   // free canvas memory (iPhone 7 has little)
      if (blob && blob.size <= 350 * 1024) break;
    }
    if (!blob) return { error: 'Could not read that photo.' };
    return { buf: await readBuf(blob), mime: 'image/jpeg', name: (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg' };
  } catch (e) {
    return { error: 'Could not read that photo.' };
  } finally { URL.revokeObjectURL(url); }
}

// Reduz a foto no próprio celular antes de enviar (≈ 250–450 KB), mantendo os números da bomba legíveis.
export async function comprimirFoto(arquivo: File | Blob, ladoMax = 1600, qualidade = 0.75): Promise<Blob> {
  const bitmap = await carregar(arquivo);
  const escala = Math.min(1, ladoMax / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * escala);
  const h = Math.round(bitmap.height * escala);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  // carimbo de data/hora no canto (ajuda o conferente e desestimula reuso de foto)
  const carimbo = new Date().toLocaleString('pt-BR', { timeZone: 'America/Belem' });
  const fs = Math.max(14, Math.round(w / 45));
  ctx.font = `600 ${fs}px sans-serif`;
  const tw = ctx.measureText(carimbo).width;
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.fillRect(w - tw - fs * 1.2, h - fs * 2, tw + fs * 1.2, fs * 2);
  ctx.fillStyle = '#fff';
  ctx.fillText(carimbo, w - tw - fs * 0.6, h - fs * 0.6);
  if ('close' in bitmap) (bitmap as ImageBitmap).close();
  return await new Promise<Blob>((ok, erro) =>
    canvas.toBlob((b) => (b ? ok(b) : erro(new Error('Falha ao processar a foto'))), 'image/jpeg', qualidade),
  );
}

async function carregar(arquivo: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(arquivo, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    } catch {
      /* cai para <img> */
    }
  }
  return await new Promise((ok, erro) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = erro;
    img.src = URL.createObjectURL(arquivo);
  });
}

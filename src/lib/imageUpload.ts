export async function prepareProfileImageDataUrl(
  file: File,
  kind: 'avatar' | 'banner'
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Выбери файл изображения (JPEG, PNG, WebP или GIF)');
  }

  // Keep small animated GIFs intact without flattening animation on canvas
  if (file.type === 'image/gif' && file.size <= 1_750_000) {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Не удалось прочитать файл'));
      };
      reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
      reader.readAsDataURL(file);
    });
  }

  if (file.size > 16 * 1024 * 1024) {
    throw new Error('Файл слишком большой (максимум 16 МБ до сжатия)');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось открыть изображение'));
      el.src = objectUrl;
    });

    const maxW = kind === 'avatar' ? 512 : 1600;
    const maxH = kind === 'avatar' ? 512 : 640;

    let targetW = img.naturalWidth || maxW;
    let targetH = img.naturalHeight || maxH;
    const scale = Math.min(1, maxW / targetW, maxH / targetH);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Не удалось обработать изображение');
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Prefer WebP with JPEG fallback for broad browser compatibility and compact size
    let dataUrl = canvas.toDataURL('image/webp', 0.86);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    }

    if (dataUrl.length > 2_500_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.76);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatListeningDuration(seconds: number): string {
  if (!seconds || seconds < 60) {
    return `${Math.max(0, Math.floor(seconds))} сек`;
  }
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours <= 0) return `${mins} мин`;
  if (mins === 0) return `${hours} ч`;
  return `${hours} ч ${mins} мин`;
}

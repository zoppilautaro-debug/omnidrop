/**
 * A photo made smaller on the device: a data URL of at most `side` pixels and `maxChars`, in WebP where the browser
 * makes it and else in JPEG. `square`: only its center, as the menu shows it.
 * It throws when the file is not an image this browser can open.
 */
export async function shrinkPhoto(file: File, side: number, maxChars: number, square = false): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth, naturalHeight } = image;
    const center = Math.min(naturalWidth, naturalHeight);
    const [width, height] = square ? [center, center] : [naturalWidth, naturalHeight];
    for (let size = side; size >= 100; size *= 0.7) {
      const scale = Math.min(1, size / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (!context) break;
      // A JPEG has no transparency: without this it would be black.
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, (naturalWidth - width) / 2, (naturalHeight - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
      // A browser that cannot make WebP answers with a PNG.
      const webp = canvas.toDataURL("image/webp", 0.82);
      const photo = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.82);
      if (photo.length <= maxChars) return photo;
    }
    throw new Error("photo_too_large");
  } finally {
    URL.revokeObjectURL(url);
  }
}

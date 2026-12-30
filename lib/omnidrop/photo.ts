/**
 * A photo made smaller on the device: a JPEG data URL of at most `side` pixels and `maxChars`.
 * It throws when the file is not an image this browser can open.
 */
export async function shrinkPhoto(file: File, side: number, maxChars: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    for (let size = side; size >= 100; size *= 0.7) {
      const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) break;
      // A JPEG has no transparency: without this it would be black.
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL("image/jpeg", 0.82);
      if (photo.length <= maxChars) return photo;
    }
    throw new Error("photo_too_large");
  } finally {
    URL.revokeObjectURL(url);
  }
}

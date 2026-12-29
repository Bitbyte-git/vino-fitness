const ONE_MB = 1024 * 1024;

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err || new Error('Unable to decode image'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

/**
 * Accepts images <= 1 MB directly; compresses images > 1 MB to <= 1 MB JPEG
 * so mobile camera photos upload reliably to the server and Cloudinary.
 */
export async function compressImageIfNeeded(file, maxBytes = ONE_MB) {
  if (!file || !file.type?.startsWith('image/')) {
    throw new Error('Please select a valid image file (JPG, PNG, WebP)');
  }

  if (file.size <= maxBytes) {
    return file;
  }

  const img = await loadImageElement(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image compression is not supported in this browser');
  }

  // Cap longest edge at 1600px first for high-MP mobile camera photos
  const initialMaxDim = 1600;
  let scale = Math.min(1, initialMaxDim / Math.max(srcWidth, srcHeight));

  const qualities = [0.88, 0.78, 0.68, 0.56, 0.44, 0.34];
  let bestBlob = null;

  for (let pass = 0; pass < 4; pass += 1) {
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const quality of qualities) {
      const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
      if (!blob) continue;
      bestBlob = blob;
      if (blob.size <= maxBytes) {
        const baseName = (file.name || 'avatar').replace(/\.[^.]+$/, '');
        return new File([blob], `${baseName}.jpg`, {
          type: 'image/jpeg',
          lastModified: Date.now(),
        });
      }
    }

    scale *= 0.72;
  }

  if (bestBlob && bestBlob.size < file.size) {
    const baseName = (file.name || 'avatar').replace(/\.[^.]+$/, '');
    return new File([bestBlob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  }

  throw new Error('Unable to compress image below 1 MB. Please choose a smaller photo.');
}

export function uploadWithProgress(url, file, contentType, onProgress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', contentType);
    request.upload.onprogress = event => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => request.status >= 200 && request.status < 300
      ? resolve()
      : reject(new Error('Cloud upload failed. Check the bucket CORS settings and try again.'));
    request.onerror = () => reject(new Error('Network error during upload. Check your connection and try again.'));
    request.onabort = () => reject(new Error('Upload was cancelled.'));
    request.send(file);
  });
}

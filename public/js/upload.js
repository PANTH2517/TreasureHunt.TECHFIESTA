import { api } from './api.js';

function send(url, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      const data = JSON.parse(xhr.responseText || '{}');
      if (xhr.status < 300) resolve(data);
      else reject(new Error((data.error && (data.error.message || data.error)) || 'Photo upload failed.'));
    };
    xhr.onerror = () => reject(Object.assign(new Error('Photo upload failed because of a network problem.'), { network: true }));
    xhr.send(formData);
  });
}

export async function uploadPhoto(blob, onProgress) {
  const sig = await api('/api/team/upload-signature', 'POST', {});
  const form = new FormData();
  if (sig.mode === 'cloudinary') {
    form.append('file', blob, 'photo.jpg');
    form.append('api_key', sig.apiKey);
    form.append('signature', sig.signature);
    for (const [key, value] of Object.entries(sig.params)) form.append(key, value);
    const result = await send(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, form, onProgress);
    return result.secure_url;
  }
  form.append('photo', blob, 'photo.jpg');
  const result = await send('/api/team/upload', form, onProgress);
  return result.url;
}

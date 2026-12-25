import { isNativeApp } from './native/platform';

/**
 * Hand a file to the user. A browser downloads it. A phone app has no
 * downloads folder of its own, so there the share sheet opens: save to Files,
 * print, or send it to the accountant over WhatsApp.
 */
export async function saveBlob(blob: Blob, name: string): Promise<void> {
  if (isNativeApp()) return shareFiles([{ blob, name }]);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The browser reads the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Phone app: several files in one share sheet. */
export async function shareFiles(
  files: { blob: Blob; name: string }[],
): Promise<void> {
  const { Directory, Filesystem, Share } = await import('./native/plugins');
  const uris: string[] = [];
  for (const { blob, name } of files) {
    const { uri } = await Filesystem.writeFile({
      // The cache is the one folder the phone empties by itself.
      directory: Directory.Cache,
      path: name.replace(/[/\\:]/g, '-'),
      data: await toBase64(blob),
    });
    uris.push(uri);
  }
  try {
    await Share.share({ files: uris, title: files[0]?.name });
  } catch (error) {
    // Closing the share sheet arrives as an error; that is a choice, not a fault.
    if (!/cancel/i.test((error as Error)?.message ?? '')) throw error;
  }
}

const toBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

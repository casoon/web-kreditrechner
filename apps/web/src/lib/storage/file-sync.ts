export interface LocalFileHandleLike {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<{
    write: (data: string) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

interface PickerWindow extends Window {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<LocalFileHandleLike[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<LocalFileHandleLike>;
}

const JSON_FILE_TYPES = [
  {
    description: 'Finanzierungsstudio JSON-Datei',
    accept: { 'application/json': ['.json'] },
  },
];

export function isFileSystemAccessSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as PickerWindow;
  return (
    typeof win.showOpenFilePicker === 'function' && typeof win.showSaveFilePicker === 'function'
  );
}

export async function pickNewLinkedFile(
  initialContent: string,
  suggestedName = 'finanzierungsstudio-daten.json'
): Promise<LocalFileHandleLike | null> {
  const win = window as PickerWindow;
  if (!win.showSaveFilePicker) return null;
  try {
    const handle = await win.showSaveFilePicker({
      suggestedName,
      types: JSON_FILE_TYPES,
    });
    await writeToLinkedFile(handle, initialContent);
    return handle;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function openExistingLinkedFile(): Promise<{
  handle: LocalFileHandleLike;
  content: string;
} | null> {
  const win = window as PickerWindow;
  if (!win.showOpenFilePicker) return null;
  try {
    const [handle] = await win.showOpenFilePicker({
      multiple: false,
      types: JSON_FILE_TYPES,
    });
    if (!handle) return null;
    const file = await handle.getFile();
    const content = await file.text();
    return { handle, content };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function writeToLinkedFile(
  handle: LocalFileHandleLike,
  content: string
): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

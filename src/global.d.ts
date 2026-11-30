import type { Project } from './model/types';

declare global {
  interface LibraryFile { path: string; url: string; name: string; }
  interface LibraryFont extends LibraryFile { family: string; }
  interface AsrPhrase { text: string; start: number; dur: number; conf: number; words: { t: string; s: number; d: number }[] | { t: string; s: number; d: number }; }
  interface Window {
    /** Present only inside the desktop app. */
    floraleaf?: {
      /** Real path of a dropped or picked file, or "" when it has none. */
      pathForFile(file: File): Promise<string>;
      mediaUrl(path: string): Promise<string>;
      mediaExists(path: string): Promise<boolean>;
      listProjects(): Promise<Project[]>;
      saveProject(p: Project): Promise<void>;
      deleteProject(id: string): Promise<void>;
      saveRecording(name: string, bytes: ArrayBuffer): Promise<{ path: string; url: string }>;
      saveDialog(name: string, ext: string): Promise<string | null>;
      writeFile(path: string, bytes: ArrayBuffer): Promise<void>;
      exportOpen(path: string): Promise<number>;
      exportChunk(id: number, bytes: ArrayBuffer, position: number): Promise<void>;
      exportClose(id: number, discard: boolean): Promise<void>;
      showInFolder(path: string): Promise<void>;
      getSettings(): Promise<Record<string, unknown>>;
      saveSettings(value: unknown): Promise<void>;
      ttsVoices(): Promise<{ name: string; culture: string; gender: string }[]>;
      ttsSpeak(request: { text: string; voice: string; rate: number }): Promise<{ path: string; url: string }>;
      asrRecognizers(): Promise<{ name: string; culture: string }[]>;
      asrTranscribe(bytes: ArrayBuffer, culture: string, seconds: number): Promise<AsrPhrase[]>;
      onAsrProgress(fn: (p: number) => void): () => void;
      onBeforeClose(fn: (quitting: boolean) => void): void;
      closeReady(): void;
      closeCancel(): void;
      takeOpenFile(): Promise<{ name: string; text: string } | null>;
      onOpenFile(fn: () => void): void;
      listFonts(): Promise<LibraryFont[]>;
      importFont(path: string): Promise<LibraryFont>;
      removeFont(path: string): Promise<void>;
      listStickers(): Promise<LibraryFile[]>;
      importSticker(path: string): Promise<LibraryFile>;
      removeSticker(path: string): Promise<void>;
      getLibrary(name: 'templates'): Promise<unknown>;
      setLibrary(name: 'templates', value: unknown): Promise<void>;
      pickFolder(): Promise<string | null>;
      freeName(dir: string, name: string): Promise<string>;
    };
  }
}
export {};

import { StateField } from "@codemirror/state";
export class TFile { path = "Story/Chapters/01 Test.md"; }
export const editorInfoField = StateField.define<{ file: TFile }>({ create: () => ({ file: new TFile() }), update: (v) => v });

import { useRef, useState, type ChangeEvent } from "react";
import { LEAVES, leafFromXml, type LoadedLeaf } from "../app/experiments";
import { errorMessage } from "./format";
import { CUSTOM_LEAF_NAME, ShapeEditor } from "./ShapeEditor";

/** The select's value while a file from the user's computer is the leaf. */
const FILE_VALUE = "__file__";

interface LeafPickerProps {
  leafId: string;
  /** Name of the file the user opened, or null when a built-in leaf is showing. */
  fileName: string | null;
  onChooseLeaf(id: string): void;
  onOpenFile(fileName: string, leaf: LoadedLeaf): void;
}

export function LeafPicker({ leafId, fileName, onChooseLeaf, onOpenFile }: LeafPickerProps) {
  const [fileError, setFileError] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const drawButton = useRef<HTMLButtonElement>(null);
  const choice = LEAVES.find((l) => l.id === leafId);

  function handleSelect(event: ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value;
    if (value === FILE_VALUE) return;
    setFileError(null);
    onChooseLeaf(value);
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // lets the same file be opened again
    if (!file) return;
    try {
      const text = await file.text();
      const leaf = leafFromXml(file.name, text);
      setFileError(null);
      onOpenFile(file.name, leaf);
    } catch (e) {
      setFileError(`That file could not be read as a VirtualLeaf leaf: ${errorMessage(e)}`);
    }
  }

  function closeEditor() {
    setDrawing(false);
    // The dialog is removed from the page, so put the keyboard focus back where it came from.
    requestAnimationFrame(() => drawButton.current?.focus());
  }

  function useDrawnLeaf(leaf: LoadedLeaf) {
    setFileError(null);
    onOpenFile(CUSTOM_LEAF_NAME, leaf);
    closeEditor();
  }

  return (
    <section className="section" aria-labelledby="leaf-heading">
      <h2 id="leaf-heading">Leaf</h2>
      <div className="field">
        <label htmlFor="leaf-select" className="field-label">Leaf shape</label>
        <select id="leaf-select" className="select" value={fileName ? FILE_VALUE : leafId} onChange={handleSelect}>
          {fileName && <option value={FILE_VALUE}>{fileName}</option>}
          {LEAVES.map((l) => (
            <option key={l.id} value={l.id}>{l.label}</option>
          ))}
        </select>
      </div>
      <p className="help">
        {fileName === CUSTOM_LEAF_NAME
          ? "A leaf you drew. The parameter values are the ones you had before."
          : fileName
            ? `Opened from your computer: ${fileName}. The parameter values are the ones saved in the file.`
            : choice?.note}
      </p>
      <div className="field">
        <label htmlFor="leaf-file" className="sr-only">VirtualLeaf .xml file</label>
        <input
          ref={fileInput}
          id="leaf-file"
          className="sr-only"
          type="file"
          tabIndex={-1}
          accept=".xml,text/xml,application/xml"
          onChange={(e) => void handleFile(e)}
        />
        <div className="button-row">
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            Open a VirtualLeaf .xml file…
          </button>
          <button ref={drawButton} type="button" className="btn" onClick={() => setDrawing(true)}>
            Draw your own leaf…
          </button>
        </div>
      </div>
      {drawing && <ShapeEditor onUse={useDrawnLeaf} onCancel={closeEditor} />}
      {fileError && <p className="problem" role="alert">{fileError}</p>}
    </section>
  );
}

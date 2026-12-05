import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ImagePlus, UploadCloud, X } from 'lucide-react';
import usePlotToast from '../../toast';
import { mapService, uploadService, validateImageFile } from '../../services';
import { Spinner } from '../common/Feedback';

const SMALL_WIDTH = 1200; // narrower than this goes soft when zoomed

const measure = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
  img.onerror = () => reject(new Error('That image could not be read. Check the file or the address and try again.'));
  img.src = src;
});

const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(bytes < 1024 * 1024 ? 2 : 1)} MB`;

function Picture({ label, src, size }) {
  return (
    <figure className="min-w-0 flex-1">
      <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
        <img src={src} alt={label} className="max-h-full max-w-full object-contain" />
      </div>
      <figcaption className="mt-1.5 text-xs text-slate-500">
        <strong className="font-semibold text-slate-700">{label}</strong>
        {size && ` · ${size.width} × ${size.height} px`}
      </figcaption>
    </figure>
  );
}

/**
 * The listing's ONE map image: choose (or drop, or link), look at it, then use
 * it. Replacing an image that already carries shapes takes an explicit
 * statement that the framing is the same, and the server asks for it too.
 */
export default function LayoutUpload({ project, shapeCount = 0, onSaved, onCancel }) {
  const toast = usePlotToast();
  const inputRef = useRef(null);
  const current = project.layoutImage?.url || null;
  const isApartment = project.type === 'APARTMENT';

  const [pick, setPick] = useState(null); // { file?, url, size, uploaded? }
  const [url, setUrl] = useState('');
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sameFraming, setSameFraming] = useState(false);
  const [oldSize, setOldSize] = useState(null);

  useEffect(() => {
    let live = true;
    if (current) measure(current).then((s) => live && setOldSize(s)).catch(() => {});
    return () => { live = false; };
  }, [current]);

  // free the preview of a file once it is let go
  useEffect(() => () => { if (pick?.file) URL.revokeObjectURL(pick.url); }, [pick?.url, pick?.file]);

  const choose = async (next) => {
    setError('');
    setSameFraming(false);
    try {
      setPick({ ...next, size: await measure(next.url) });
    } catch (err) {
      if (next.file) URL.revokeObjectURL(next.url);
      setError(err.message);
    }
  };

  const takeFile = (file) => {
    if (!file || busy) return;
    const problem = validateImageFile(file);
    if (problem) { setError(problem); return; }
    choose({ file, url: URL.createObjectURL(file) });
  };

  const takeUrl = (e) => {
    e.preventDefault();
    const clean = url.trim();
    if (!/^https?:\/\//i.test(clean)) { setError('Enter a full image address starting with https://'); return; }
    choose({ url: clean });
  };

  const needsFraming = Boolean(current && shapeCount);
  const reshaped = oldSize && pick?.size && Math.abs(oldSize.width / oldSize.height - pick.size.width / pick.size.height) > 0.01;

  const use = async () => {
    setBusy(true);
    setError('');
    try {
      let image = pick.uploaded || (pick.file ? null : { url: pick.url });
      if (!image) {
        setProgress(0);
        image = await uploadService.uploadImage(pick.file, setProgress);
        setPick((p) => ({ ...p, uploaded: image })); // a retry need not upload again
      }
      setProgress(null);
      const data = await mapService.save(project.propertyId, { layoutImage: image, ...(needsFraming && { keepShapes: sameFraming }) });
      toast.success(current ? 'Map image replaced. Check that every shape still sits on its unit.' : 'Layout image saved. You can start mapping.');
      onSaved(data);
    } catch (err) {
      setError(err.status === 403 ? `You do not have permission to change this map. ${err.message}` : `The image was not saved: ${err.message}`);
    } finally {
      setProgress(null);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        {isApartment
          ? 'One image for the complete building layout. Floors share it: you pick a floor while mapping and draw its flats on this image.'
          : 'One clear, high-resolution image of the whole layout. Every plot is drawn on top of it.'}
      </p>

      {needsFraming && (
        <div className="flex gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="note">
          <AlertTriangle size={18} className="mt-0.5" />
          <p>
            {shapeCount} shape{shapeCount === 1 ? ' is' : 's are'} drawn on the current image. Their positions are measured on it, so on a
            differently framed or cropped image <strong>they will no longer line up</strong>. Only a sharper copy of the same layout is safe.
          </p>
        </div>
      )}

      {!pick ? (
        <>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragEnter={() => setOver(true)}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); takeFile(e.dataTransfer.files?.[0]); }}
            data-over={over || undefined}
            className={`flex aspect-[16/9] min-h-[180px] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 text-center transition ${
              over ? 'border-pm-600 bg-pm-100 text-pm-700' : 'border-slate-300 bg-slate-50 text-slate-500 hover:border-pm-500 hover:text-pm-600'
            }`}
          >
            <UploadCloud size={34} />
            <span className="text-sm font-semibold">{over ? 'Drop the image here' : 'Drag the image here, or click to browse'}</span>
            <span className="text-xs">JPG, PNG or WEBP · up to 5 MB · {SMALL_WIDTH} px wide or more works best</span>
          </button>
          <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden data-layout-file
                 onChange={(e) => { takeFile(e.target.files?.[0]); e.target.value = ''; }} />
          <form className="flex gap-2" onSubmit={takeUrl} noValidate>
            <input className="pm-input" aria-label="Image address" placeholder="…or paste an image address (https://)" value={url} onChange={(e) => setUrl(e.target.value)} />
            <button type="submit" className="pm-btn-secondary flex-none">Preview</button>
          </form>
        </>
      ) : (
        <div className="pm-enter space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row">
            {current && <Picture label="Current image" src={current} size={oldSize} />}
            <Picture label={current ? 'New image' : 'Preview'} src={pick.url} size={pick.size} />
          </div>
          <p className="text-xs text-slate-500">
            {pick.file ? `${pick.file.name} · ${megabytes(pick.file.size)}` : 'From an image address'}
          </p>
          {pick.size.width < SMALL_WIDTH && (
            <p className="text-xs text-amber-700">This image is only {pick.size.width} px wide and may look soft when buyers zoom in.</p>
          )}
          {needsFraming && (
            <div className="space-y-2">
              {reshaped && (
                <p className="text-sm font-medium text-red-700" role="alert">
                  The new image has different proportions from the current one, so the shapes will almost certainly be out of place.
                </p>
              )}
              <label className="flex items-start gap-2.5 text-sm text-slate-700">
                <input type="checkbox" className="mt-1 h-4 w-4 accent-pm-600" checked={sameFraming} onChange={(e) => setSameFraming(e.target.checked)} />
                <span>I have compared the two: the new image has the same framing. I will check every shape after replacing.</span>
              </label>
            </div>
          )}
          {progress !== null && (
            <div role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
              <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="pm-bar h-full bg-pm-600" style={{ transform: `scaleX(${progress / 100})` }} />
              </div>
              <p className="mt-1 text-xs text-slate-500">Uploading… {progress}%</p>
            </div>
          )}
        </div>
      )}

      {error && <p className="text-sm font-medium text-red-700" role="alert">{error}</p>}

      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && <button type="button" className="pm-btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>}
        {pick && (
          <>
            <button type="button" className="pm-btn-ghost" onClick={() => { setPick(null); setError(''); }} disabled={busy}>
              <X size={16} /> Choose another
            </button>
            <button type="button" className="pm-btn-primary" onClick={use} disabled={busy || (needsFraming && !sameFraming)}>
              {busy ? <Spinner size={16} /> : <ImagePlus size={16} />}
              {busy ? 'Saving…' : current ? 'Replace image' : 'Use this image'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

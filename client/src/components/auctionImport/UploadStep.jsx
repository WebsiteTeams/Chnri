import TwoUploads from '../import/TwoUploads.jsx';
import { SHEET_FILE } from '../../utils/auctionImport.js';

export default function UploadStep({ onUploaded, onBack }) {
  return (
    <div className="stack bi-enter">
      <section className="card card-p">
        <h3>2. Upload your files</h3>
        <p className="muted small mt-1">Both are needed: the auction details, and one ZIP with the pictures and documents they name.</p>
        <div className="mt-2">
          <TwoUploads sheet={SHEET_FILE} url="/bank-auction-imports" submitLabel="Upload and check" onDone={onUploaded}
                      extra={<button type="button" className="btn btn-outline" onClick={onBack}>Back</button>} />
        </div>
        <p className="tiny muted mt-1">Nothing is imported yet. You review the result and confirm first.</p>
      </section>
    </div>
  );
}

import { useToast } from '../../context/ToastContext.jsx';
import api from '../../api/client.js';
import { Document } from '../Icons.jsx';
import { download, workbookProblem } from '../../utils/bulkImport.js';
import TwoUploads from './TwoUploads.jsx';

const TEMPLATE = 'RNI_Bulk_Property_Import_Template.xlsx';
export const WORKBOOK = { title: 'Excel workbook', hint: '.xlsx only · up to 5 MB · 200 properties, 1000 units', accept: '.xlsx', problem: workbookProblem };

export default function UploadStep({ onChecked }) {
  const toast = useToast();
  const getTemplate = () => download(api, '/property-imports/template', TEMPLATE).catch(() => toast.error('The template could not be downloaded'));

  return (
    <div className="stack bi-enter">
      <section className="card card-p bi-intro">
        <div>
          <h3>Start from the template</h3>
          <p className="muted small mt-1">One row per property on <b>Properties</b>. Put each flat of a building on <b>Units</b>, linked by the building&apos;s key. Name your files on <b>Media</b> and <b>Documents</b>, and put the files themselves in one ZIP.</p>
        </div>
        <button type="button" className="btn btn-outline" onClick={getTemplate}><Document /> Download Template</button>
      </section>

      <section className="card card-p">
        <TwoUploads sheet={WORKBOOK} url="/property-imports/analyze" submitLabel="Check files" onDone={onChecked}
                    extra={<span className="tiny muted">Checking creates nothing. You review the result and confirm first.</span>} />
      </section>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import api, { errMsg, errFields } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import ImagePicker from '../../components/ImagePicker.jsx';
import MediaManager from '../../components/property/MediaManager.jsx';
import DocumentsPanel from '../../components/property/DocumentsPanel.jsx';
import ListingPreview from '../../components/property/ListingPreview.jsx';
import { Block, ChoiceCards, Chips, Counter, Switch } from '../../components/property/FormControls.jsx';
import { amenityIcon } from '../../components/property/amenityIcons.js';
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, uploadDocument } from '../../components/property/documents.js';
import { mapService } from '../../plotmap/services.js';
import TourEmbed from '../../components/TourEmbed.jsx';
import FeatureTour, { TourHelp } from '../../components/onboarding/FeatureTour.jsx';
import { useFeatureTour } from '../../components/onboarding/useFeatureTour.js';
import { TOUR_STEPS } from '../../components/onboarding/tourTour.jsx';
import { Field, LoadError, Notice, PageLoader } from '../../components/ui.jsx';
import { AMENITY_LIST, CITIES, TYPE_LABEL, PURPOSE_LABEL, money, rupees, titleCase } from '../../utils/format.js';
import { STEPS, NO_ROOMS, blankForm, fromProperty, toPayload, groupsFor, stepErrors, firstProblem, isRentalPurpose } from '../../utils/propertyForm.js';
import {
  Check, ArrowRight, ChevronLeft, X, MapPin, Camera, Lock, Edit, Ruler, Shield, Eye,
  Key, Handshake, Users, Document, Building, Home, Layers, Grid, Briefcase, Store, Warehouse, Tree, Sparkle, User,
} from '../../components/Icons.jsx';

const PURPOSE_ICON = { sale: Key, rent: Handshake, pg: Users, lease: Document };
const TYPE_ICON = {
  apartment: Building, villa: Home, 'independent-house': Layers, plot: Grid,
  office: Briefcase, shop: Store, warehouse: Warehouse, farmhouse: Tree,
};
const FACINGS = ['East', 'West', 'North', 'South', 'North-East', 'North-West', 'South-East', 'South-West'];
const PURPOSE_NOTE = { sale: 'Find a buyer', rent: 'Monthly tenancy', pg: 'Rooms or beds', lease: 'Longer term' };
// [icon, heading, tip] for each of STEPS
const STEP_INFO = [
  [Home, 'The basics', 'Start with what you are offering. A specific title gets noticed.'],
  [Ruler, 'Size and features', 'Only what fits your property type is asked.'],
  [MapPin, 'Where it is', 'Buyers see the area. The exact address stays private.'],
  [Sparkle, 'Your price', 'Your lowest acceptable figure is never shown to buyers.'],
  [Camera, 'Show it off', 'Bright, wide photos work best. Drag to reorder and pick a cover.'],
  [Document, 'Prove ownership', 'Stored privately and opened only by you and RNI reviewers.'],
  [User, 'Owner and final check', 'Private details for verification. Then look over everything.'],
];
// the step that holds each field the server may complain about
const FIELD_STEP = [
  [/^(title|description|purpose|property_type|availability|condition|possession)/, 0],
  [/^(location|address|latitude|longitude|locality|city|state|pincode)/, 2],
  [/^(price|maintenance|pricing)/, 3],
  [/^(images|cover_image|video_url|floor_plan_url|tour_embed)/, 4],
  [/^owner_info/, 6],
];
const stepOf = (field) => FIELD_STEP.find(([re]) => re.test(field))?.[1] ?? 1;

export default function PropertyForm() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { isAdmin } = useAuth();
  const editing = !!id;

  const [f, setF] = useState(() => {
    if (editing) return blankForm();
    // carried over from the owner registration wizard
    const purpose = searchParams.get('purpose');
    const type = searchParams.get('type');
    return blankForm({
      purpose: PURPOSE_LABEL[purpose] ? purpose : '',
      property_type: TYPE_LABEL[type] ? type : '',
      city: searchParams.get('city'), locality: searchParams.get('locality'),
    });
  });
  const [original, setOriginal] = useState(null);
  const [step, setStep] = useState(0);
  // the Media step is where a 3D tour is added: show how once, unless this listing already has one
  const tour3d = useFeatureTour('tour', { auto: step === 4 && !f.tour_embed });
  const [busy, setBusy] = useState('');
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const [files, setFiles] = useState([]); // documents waiting for the listing to exist
  const [mapImage, setMapImage] = useState('');
  const [savedMapImage, setSavedMapImage] = useState('');
  // one key per filled form, so a double click or a retry cannot make two listings
  const submissionKey = useRef(`${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
  const sent = useRef(false);
  const formRef = useRef(null);
  const still = useReducedMotion();
  const [reached, setReached] = useState(0); // the furthest step opened
  const [direction, setDirection] = useState(1);
  const railRef = useRef(null);
  // on a narrow screen the rail scrolls: keep the current step in sight
  useEffect(() => {
    const list = railRef.current;
    const item = list?.children[step];
    if (item) list.scrollTo({ left: item.offsetLeft - list.offsetLeft - (list.clientWidth - item.clientWidth) / 2, behavior: still ? 'auto' : 'smooth' });
  }, [step, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = () => {
    setLoading(true); setLoadError('');
    api.get(`/properties/${id}/manage`)
      .then((r) => { setOriginal(r.data.data); setF(fromProperty(r.data.data)); })
      .catch((e) => setLoadError(errMsg(e, 'Could not load this listing')))
      .finally(() => setLoading(false));
    mapService.get(id)
      .then((d) => { const url = d.project.layoutImage?.url || ''; setMapImage(url); setSavedMapImage(url); })
      .catch(() => {});
  };
  useEffect(() => { if (editing) load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key) => (e) => {
    const v = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e;
    const [head, tail] = key.split('.');
    setF((prev) => (tail ? { ...prev, [head]: { ...prev[head], [tail]: v } } : { ...prev, [head]: v }));
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const type = f.property_type;
  const groups = useMemo(() => groupsFor(type, f.purpose), [type, f.purpose]);
  const has = (g) => groups.includes(g);
  const rental = isRentalPurpose(f.purpose);
  const rooms = !NO_ROOMS.includes(type);
  const status = original?.status;
  const goesToReview = !isAdmin && (!editing || status === 'rejected');
  const submitLabel = goesToReview ? 'Submit Property for Verification' : editing ? 'Save changes' : 'Publish listing';
  const options = { needsDeclaration: goesToReview };

  function show(next) {
    setDirection(next >= step ? 1 : -1);
    setStep(next);
    setReached((r) => Math.max(r, next));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** Takes the eye (and the keyboard) to the first thing that needs fixing. */
  function revealProblem() {
    setTimeout(() => {
      const spot = formRef.current?.querySelector('.invalid, .field .err, .err-text');
      if (!spot) return;
      spot.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
      spot.focus?.({ preventScroll: true });
    }, 350);
  }

  function goTo(next) {
    if (next > step) {
      const problems = stepErrors(f, step, options);
      if (Object.keys(problems).length) { setErrors(problems); revealProblem(); return; }
    }
    setErrors({});
    show(next);
  }

  /** From the step rail, the preview and the review: back is free, forward
   *  passes through the current step's checks. */
  function jump(i) {
    if (i === step) return;
    if (editing || i <= reached) { setErrors({}); show(i); } else goTo(Math.min(i, step + 1));
  }

  async function submit(e) {
    e.preventDefault();
    if (sent.current) return;
    if (step < STEPS.length - 1 && !editing) { goTo(step + 1); return; }
    const problem = firstProblem(f, options);
    if (problem) { setErrors(problem.errors); show(problem.step); setError(Object.values(problem.errors)[0]); revealProblem(); return; }

    sent.current = true;
    setError(''); setErrors({}); setBusy('Saving property…');
    try {
      const payload = toPayload(f, { editing, submissionKey: editing ? undefined : submissionKey.current });
      const { data } = editing ? await api.put(`/properties/${id}`, payload) : await api.post('/properties', payload);
      const property = data.data;

      // documents and the map come after the listing, so neither can lose it
      let failedDocs = 0;
      for (const [i, doc] of files.entries()) {
        setBusy(`Uploading document ${i + 1} of ${files.length}…`);
        try { await uploadDocument(property.id, doc); } catch { failedDocs += 1; } // eslint-disable-line no-await-in-loop
      }
      if (failedDocs) toast.error(`${failedDocs} document(s) did not upload. The property is saved; upload them again below.`);
      if (mapImage !== savedMapImage) {
        try { await mapService.save(property.id, { layoutImage: mapImage ? { url: mapImage } : null }); } catch (err) {
          toast.error(`The listing was saved, but its map image was not: ${err.message}`);
        }
      }

      if (editing) toast.success(data.data.reverification_required
        ? 'Saved. Because reviewed details changed, the listing is hidden until it is verified again.'
        : 'Listing updated');
      if (!editing && property.status !== 'pending') toast.success('Property posted. It is live.');
      const submitted = property.status === 'pending' && (!editing || status === 'rejected' || data.data.reverification_required);
      nav(`/dashboard/property/${property.id}/status${submitted ? '?submitted=1' : ''}`, { replace: true });
    } catch (err) {
      sent.current = false;
      const fields = errFields(err);
      setErrors(fields);
      setError(errMsg(err));
      const first = Object.keys(fields)[0];
      if (first) { show(stepOf(first)); revealProblem(); }
    } finally {
      setBusy('');
    }
  }

  if (loading) return <PageLoader label="Loading listing…" />;
  if (loadError) return <LoadError title="We could not load this listing" message={loadError} onRetry={load} />;

  const read = (key) => { const [head, tail] = key.split('.'); return tail ? f[head][tail] : f[head]; };
  const input = (key, label, props = {}) => {
    const { hint, required, full, unit, prefix, ...rest } = props;
    const control = <input className={`input ${errors[key] ? 'invalid' : ''}`} value={read(key)} onChange={set(key)} aria-label={label} aria-invalid={!!errors[key]} {...rest} />;
    return (
      <Field label={label} hint={hint} required={required} error={errors[key]} className={full ? 'full' : ''}>
        {unit || prefix ? <div className="affix">{prefix && <span>{prefix}</span>}{control}{unit && <span>{unit}</span>}</div> : control}
      </Field>
    );
  };
  const select = (key, label, list, props = {}) => (
    <Field label={label} hint={props.hint} error={errors[key]}>
      <select className="select" value={read(key)} onChange={set(key)} aria-label={label}>
        {props.blank !== false && <option value="">{props.blank || 'Select'}</option>}
        {list.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}
      </select>
    </Field>
  );
  const chips = (key, label, list, props = {}) => (
    <Field label={label} hint={props.hint} error={errors[key]} className="full">
      <Chips label={label} options={list} value={read(key)} onChange={set(key)} required={props.required} />
    </Field>
  );
  const counter = (key, label, min = 0, max = 10) => (
    <Field label={label} error={errors[key]}>
      <Counter label={label} value={read(key)} onChange={set(key)} min={min} max={max} />
    </Field>
  );
  const check = (key, label) => <Switch key={key} checked={!!read(key)} onChange={set(key)}>{label}</Switch>;
  const number = { inputMode: 'decimal' };
  const unitLabel = { sqft: 'sq.ft', sqyd: 'sq.yd', cent: 'cent', acre: 'acre', sqm: 'sq.m' }[f.area_unit];
  const sized = { ...number, unit: unitLabel };
  const feet = { ...number, unit: 'ft' };
  const rupee = { inputMode: 'numeric', prefix: '₹' };
  const rateArea = { carpet: f.carpet_area, plot: f.specs.plot_area, total: f.specs.total_area }[f.pricing.area_basis] ?? f.built_up_area;
  const rate = !rental && Number(f.price) > 0 && Number(rateArea) > 0 ? Math.round(Number(f.price) / Number(rateArea)) : 0;
  const counted = (value, max) => `${String(value).length} / ${max}`;
  const [StepIcon, stepTitle, stepTip] = STEP_INFO[step];
  const mainArea = [f.built_up_area, f.specs.plot_area, f.specs.total_area].find((v) => Number(v) > 0);
  const review = [
    [0, 'Basics', [PURPOSE_LABEL[f.purpose], TYPE_LABEL[type], f.title]],
    [1, 'Size', [rooms && f.bhk ? `${f.bhk} BHK` : '', mainArea ? `${mainArea} ${unitLabel}` : '', f.amenities.length ? `${f.amenities.length} amenities` : '']],
    [2, 'Location', [f.locality, f.city, f.pincode]],
    [3, 'Price', [Number(f.price) > 0 ? rupees(f.price) : '', f.price_negotiable ? 'Negotiable' : '']],
    [4, 'Media', [`${f.images.length} photo${f.images.length === 1 ? '' : 's'}`, f.video_url ? 'Video' : '', f.tour_embed ? '3D tour' : '']],
    !editing && [5, 'Documents', [files.length ? `${files.length} ready to upload` : 'None attached yet']],
  ].filter(Boolean);

  return (
    <form ref={formRef} onSubmit={submit} className="property-form" noValidate>
      <div className="row-between mb-3 wrap" style={{ gap: 10 }}>
        <div>
          <h2>{editing ? 'Edit property' : 'Post a property'}</h2>
          <p className="muted small mt-1">Step {step + 1} of {STEPS.length} · {STEPS[step]}</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => nav(-1)}><ChevronLeft /> Back</button>
      </div>

      <nav className="rail card" aria-label="Form steps">
        <progress className="form-progress" max={STEPS.length} value={step + 1} aria-label="Form progress" />
        <ol ref={railRef}>
          {STEPS.map((s, i) => {
            const Icon = STEP_INFO[i][0];
            const visited = editing || i <= reached;
            const broken = i !== step && visited && Object.keys(stepErrors(f, i, options)).length > 0;
            const done = i !== step && visited && !broken;
            return (
              <li key={s} className={`${step === i ? 'on' : ''} ${done ? 'done' : ''} ${broken ? 'bad' : ''}`}>
                <button type="button" aria-current={step === i ? 'step' : undefined} onClick={() => jump(i)}>
                  <span className="rail-dot">{done ? <Check /> : <Icon />}</span>
                  <span className="rail-name">{s}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="form-layout">
      <div className="form-main">
      {error && <div className="mb-2"><Notice type="err">{error}</Notice></div>}
      {editing && !isAdmin && status && !['pending', 'rejected'].includes(status) && (
        <div className="mb-2"><Notice type="info">
          This listing is approved. Changing reviewed facts (title, description, type, size, price, location, ownership,
          photos added or removed, video, floor plan or tour) hides it until it is verified again.
        </Notice></div>
      )}
      {status === 'rejected' && original.review_note && <div className="mb-2"><Notice type="err">Not approved: {original.review_note}</Notice></div>}

      <motion.div key={step} initial={still ? false : { opacity: 0, x: 28 * direction }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.28, ease: 'easeOut' }}>
      <header className="step-head">
        <span className="step-ic"><StepIcon /></span>
        <div><h3>{stepTitle}</h3><p>{stepTip}</p></div>
      </header>

      {step === 0 && (
        <section className="form-sec card">
          <h3 className="sr-only">Basic information</h3>
          <Block title="I want to" icon={Key}>
            <ChoiceCards compact label="Purpose" value={f.purpose} onChange={set('purpose')}
                         options={Object.entries(PURPOSE_LABEL).map(([k, v]) => [k, v, PURPOSE_ICON[k], PURPOSE_NOTE[k]])} />
          </Block>
          <Block title="Property type" icon={Building}>
            <ChoiceCards label="Property type" value={type} onChange={set('property_type')}
                         options={Object.entries(TYPE_LABEL).map(([k, v]) => [k, v, TYPE_ICON[k]])} />
          </Block>
          <Block title="Tell buyers about it" icon={Edit}>
            <div className="form-grid">
              {input('title', 'Listing title', { required: true, full: true, maxLength: 200, hint: counted(f.title, 200), placeholder: 'e.g. 3 BHK apartment in Adyar with sea breeze' })}
              <Field label="Description" className="full" error={errors.description} hint={counted(f.description, 5000)}>
                <textarea className="textarea" rows={5} maxLength={5000} value={f.description} onChange={set('description')}
                          placeholder="Condition, connectivity, nearby schools and hospitals" aria-label="Description" />
              </Field>
              {chips('condition', 'Property condition', [['new', 'New'], ['excellent', 'Excellent'], ['good', 'Good'], ['needs-work', 'Needs work']])}
              {chips('possession', 'Construction status', [['ready-to-move', 'Ready to move'], ['under-construction', 'Under construction']], { required: true })}
              {chips('availability', 'Availability',
                !editing || ['pending', 'rejected', 'approved'].includes(status)
                  ? [['available', 'Available'], ['under-construction', 'Under construction']]
                  : [['available', 'Available'], ['under-construction', 'Under construction'], ['sold', 'Sold'], ['rented', 'Rented'], ['paused', 'Paused'], ['unavailable', 'Unavailable']])}
              {input('availability_date', 'Available from', { type: 'date' })}
            </div>
          </Block>
        </section>
      )}

      {step === 1 && (
        <section className="form-sec card">
          <h3 className="sr-only">Specifications</h3>
          <Block title="Size" icon={Ruler} note="At least one area is needed.">
            <div className="form-grid">
              {chips('area_unit', 'Area unit', [['sqft', 'sq.ft'], ['sqyd', 'sq.yd'], ['cent', 'cent'], ['acre', 'acre'], ['sqm', 'sq.m']], { required: true })}
              {type !== 'plot' && input('built_up_area', 'Built-up area', sized)}
              {type !== 'plot' && input('carpet_area', 'Carpet area', sized)}
              {type !== 'apartment' && input('specs.plot_area', 'Plot area', sized)}
              {input('specs.total_area', 'Total area', sized)}
              {has('land') && input('land.length', 'Length (ft)', feet)}
              {has('land') && input('land.width', 'Width (ft)', feet)}
            </div>
          </Block>

          {(rooms || ['apartment', 'office', 'shop'].includes(type)) && (
            <Block title="Rooms and layout" icon={Layers}>
              <div className="form-grid">
                {rooms && ['apartment', 'villa', 'independent-house', 'farmhouse'].includes(type) && (
                  <>
                    {counter('bhk', type === 'apartment' ? 'BHK' : 'Bedrooms', 1)}
                    {counter('bathrooms', 'Bathrooms')}
                    {counter('balconies', 'Balconies', 0, 8)}
                  </>
                )}
                {rooms && chips('furnishing', 'Furnishing', ['unfurnished', 'semi-furnished', 'fully-furnished'].map((v) => [v, titleCase(v)]))}
                {['apartment', 'office', 'shop'].includes(type) && input('floor_no', 'Floor number', number)}
                {['apartment', 'office', 'shop'].includes(type) && input('total_floors', 'Total floors', number)}
                {has('residential') && type === 'apartment' && input('residential.building_name', 'Building name')}
                {has('residential') && type !== 'apartment' && input('residential.floors', 'Floors', number)}
              </div>
            </Block>
          )}

          <Block title="Features and utilities" icon={TYPE_ICON[type]}>
            <div className="form-grid">
              {has('land') && input('land.classification', 'Land classification', { placeholder: 'Residential, agricultural…' })}
              {has('land') && chips('land.layout_approval', 'Layout approval', [['approved', 'Approved'], ['applied', 'Applied for'], ['not-approved', 'Not approved']])}
              {has('commercial') && input('commercial.subtype', 'Commercial subtype', { placeholder: 'Showroom, IT office…' })}
              {has('commercial') && input('commercial.power_capacity', 'Power capacity', { placeholder: 'e.g. 25 kVA' })}
              {has('commercial') && input('commercial.road_access', 'Road access')}
              {has('warehouse') && input('warehouse.ceiling_height', 'Ceiling height (ft)', feet)}
              {has('warehouse') && input('warehouse.loading_access', 'Loading and unloading access')}
              {has('warehouse') && input('warehouse.storage', 'Storage facilities')}
              {has('pg') && chips('pg.sharing_type', 'Sharing type', [['single', 'Single'], ['double', 'Double'], ['triple', 'Triple'], ['four-plus', 'Four or more']])}
              {has('pg') && chips('pg.food', 'Food', [['included', 'Included'], ['optional', 'Optional'], ['not-available', 'Not available']])}
              {has('pg') && chips('pg.gender_preference', 'Gender preference', [['any', 'Any'], ['male', 'Male'], ['female', 'Female']])}
              {has('pg') && input('pg.total_rooms', 'Total rooms', number)}
              {has('pg') && input('pg.available_beds', 'Available beds', number)}
              {chips('facing', 'Facing', FACINGS)}
              {input('specs.road_width', 'Road width (ft)', feet)}
              {type !== 'plot' && input('age_years', 'Property age (years)', number)}
              {has('residential') && type !== 'apartment' && input('residential.water_source', 'Water source', { placeholder: 'Borewell, corporation…' })}
              {counter('specs.covered_parking', 'Covered parking spaces', 0, 50)}
              {counter('specs.open_parking', 'Open parking spaces', 0, 50)}
              {input('specs.water', 'Water availability', { placeholder: 'e.g. Corporation water, 24 hours' })}
              {input('specs.electricity', 'Electricity', { placeholder: 'e.g. Three phase connection' })}
              <div className="full switch-row">
                {type === 'apartment' && check('residential.lift', 'Lift available')}
                {has('residential') && type !== 'apartment' && check('residential.garden', 'Garden')}
                {has('land') && check('land.corner_plot', 'Corner plot')}
                {has('commercial') && check('commercial.washroom', 'Washroom available')}
                {has('warehouse') && check('warehouse.truck_access', 'Truck access')}
                {has('warehouse') && check('warehouse.office_space', 'Office space')}
              </div>
            </div>
          </Block>

          <Block title="Amenities" icon={Sparkle} note={`${f.amenities.length} selected. Tap to add or remove.`}>
            <div className="amenity-picker">
              {AMENITY_LIST.map((a) => {
                const on = f.amenities.includes(a);
                const Icon = amenityIcon(a);
                return (
                  <button key={a} type="button" aria-pressed={on} className={on ? 'on' : ''}
                          onClick={() => set('amenities')(on ? f.amenities.filter((x) => x !== a) : [...f.amenities, a])}>
                    <Icon /> <span>{a}</span> {on && <Check className="tick" />}
                  </button>
                );
              })}
            </div>
          </Block>
        </section>
      )}

      {step === 2 && (
        <section className="form-sec card">
          <h3 className="sr-only">Location</h3>
          <Block title="Shown to buyers" icon={Eye}>
            <Field label="City" required error={errors.city}>
              <Chips label="City" required options={[...new Set([...CITIES, f.city].filter(Boolean))]} value={f.city} onChange={set('city')} />
            </Field>
            <div className="form-grid">
              {input('locality', 'Locality / area', { required: true, placeholder: 'e.g. Adyar' })}
              {input('pincode', 'Pincode', { inputMode: 'numeric', maxLength: 10 })}
              {input('location.district', 'District')}
              {input('state', 'State')}
              {input('location.country', 'Country')}
              {input('location.landmark', 'Nearby landmark')}
              {input('location.street', 'Street name')}
              <div className="full switch-row">{check('location.show_street', 'Show the street name publicly')}</div>
            </div>
          </Block>
          <Block title="Public map pin (optional)" icon={MapPin} note="A point near the property, not on it. Buyers see this one.">
            <div className="form-grid">
              {input('location.approx_latitude', 'Approximate latitude', number)}
              {input('location.approx_longitude', 'Approximate longitude', number)}
            </div>
          </Block>
          <Block title="Private: only you and RNI reviewers" icon={Lock} tone="private">
            <div className="form-grid">
              {input('location.door_number', 'Door number')}
              {input('location.survey_number', 'Survey number')}
              {input('address', 'Full address', { full: true, maxLength: 255 })}
              {input('latitude', 'Exact latitude', number)}
              {input('longitude', 'Exact longitude', number)}
            </div>
          </Block>
        </section>
      )}

      {step === 3 && (
        <section className="form-sec card">
          <h3 className="sr-only">Pricing</h3>
          <div className="price-hero">
            {input('price', rental ? 'Expected monthly rent (₹)' : 'Expected selling price (₹)', { ...rupee, required: true, placeholder: '0' })}
            <div className="price-read" aria-live="polite">
              {Number(f.price) > 0 ? (
                <>
                  <strong>{money(f.price)}{rental && <small> / month</small>}</strong>
                  <span>{rupees(f.price)}</span>
                  {rate > 0 && <span>{rupees(rate)} per {unitLabel}</span>}
                </>
              ) : <span>Type the full amount in rupees.</span>}
            </div>
            <div className="switch-row">{check('price_negotiable', 'Price is negotiable')}</div>
          </div>
          <Block title="Terms" icon={Handshake}>
            <div className="form-grid">
              {!rental && chips('pricing.area_basis', 'Calculate price per unit area on',
                [['built-up', 'Built-up area'], ['carpet', 'Carpet area'], ['plot', 'Plot area'], ['total', 'Total area']], { hint: 'Built-up area is used if you choose none' })}
              {input('maintenance', 'Maintenance charges (₹ / month)', rupee)}
              {rental && input('pricing.advance', 'Advance amount (₹)', rupee)}
              {rental && input('pricing.security_deposit', 'Security deposit (₹)', rupee)}
              {input('pricing.brokerage', 'Brokerage', { placeholder: 'e.g. None, or one month rent' })}
              {input('pricing.payment_terms', 'Payment terms', { full: true, maxLength: 500 })}
            </div>
          </Block>
          <Block title="Only for you and RNI" icon={Lock} tone="private">
            <div className="form-grid">
              {input('pricing.owner_min_price', 'Private: lowest price you would accept (₹)', { ...rupee, hint: 'Never shown to buyers. Only you and RNI reviewers see it.' })}
            </div>
          </Block>
        </section>
      )}

      <FeatureTour tour={tour3d} steps={TOUR_STEPS} theme="tour" label="How 3D tours work" ctaLabel="Add a 3D Tour"
                   onCta={() => setTimeout(() => document.querySelector('textarea[aria-label="3D tour"]')?.focus(), 0)} />

      {step === 4 && (
        <section className="form-sec card">
          <h3 className="sr-only">Photos and media</h3>
          <p className="muted">Add interior, exterior, drone, 360°, floor plan and layout images, and choose each one&apos;s type.</p>
          <MediaManager images={f.images} cover={f.cover_image} onBusy={setUploading}
                        onChange={(images, cover) => setF((p) => ({ ...p, images, cover_image: cover }))} />
          <div className="form-grid mt-3">
            {input('video_url', 'Property video address', { placeholder: 'https://www.youtube.com/watch?v=…' })}
            {input('floor_plan_url', 'Floor plan image address', { placeholder: 'https://…' })}
            {has('pg') || input('rera_number', 'RERA registration number', { hint: 'Shown publicly' })}
            <Field label="3D tour: embed code or share link" error={errors.tour_embed} className="full">
              <textarea className="textarea" rows={3} value={f.tour_embed} onChange={set('tour_embed')} aria-label="3D tour"
                        placeholder="https://my.matterport.com/show/?m=…" />
              <span><TourHelp tour={tour3d} className="btn btn-ghost btn-sm">How 3D tours work</TourHelp></span>
            </Field>
          </div>
          {previewSrc(f.tour_embed) && <TourEmbed url={previewSrc(f.tour_embed)} provider="matterport" poster={f.images[0]?.url} title="Tour preview" />}
          <h4 className="mt-3">Interactive {type === 'apartment' ? 'flat' : 'plot'} map <span className="badge badge-outline">Optional</span></h4>
          <ImagePicker value={mapImage ? [mapImage] : []} onChange={(list) => setMapImage(list[list.length - 1] || '')} max={1} />
          {editing && mapImage && mapImage === savedMapImage && <Link to={`/dashboard/property/${id}/mapping`} className="strong small">Open the mapping editor →</Link>}
        </section>
      )}

      {step === 5 && (
        <section className="form-sec card">
          <h3 className="sr-only">Legal documents</h3>
          {editing ? <DocumentsPanel propertyId={id} /> : (
            <>
              <p className="muted">
                {f.purpose === 'sale' ? 'For a sale, our team needs the sale deed, parent document and encumbrance certificate before approval. ' : ''}
                Files are uploaded privately when you submit. You can also add them later.
              </p>
              <PendingDocuments files={files} onChange={setFiles} />
            </>
          )}
        </section>
      )}

      {step === 6 && (
        <section className="form-sec card">
          <h3 className="sr-only">Owner details</h3>
          <p className="muted">Private. Used by RNI to verify the listing; never shown to buyers. We do not ask for Aadhaar or PAN.</p>
          <div className="form-grid">
            {input('owner_info.name', 'Owner name')}
            {input('owner_info.mobile', 'Owner mobile', { inputMode: 'numeric', maxLength: 10 })}
            {input('owner_info.email', 'Owner email', { type: 'email' })}
            {chips('owner_info.ownership_type', 'Ownership', [['single', 'Single owner'], ['joint', 'Joint ownership']], { required: true })}
            {input('owner_info.address', 'Owner address', { full: true, maxLength: 500, hint: 'Stored encrypted' })}
            {f.owner_info.ownership_type === 'joint' && input('owner_info.joint_owners', 'Joint owner details', { full: true, maxLength: 500, hint: 'Stored encrypted' })}
            <div className={`full declare ${f.owner_info.declared ? 'on' : ''}`}>
              <label className="checkline">
                <input type="checkbox" checked={f.owner_info.declared} onChange={set('owner_info.declared')} />
                I declare that these details are correct and that I am the owner or am authorised by the owner to list this property.
              </label>
              {errors['owner_info.declared'] && <p className="err-text small">{errors['owner_info.declared']}</p>}
            </div>
          </div>
        </section>
      )}

      {step === STEPS.length - 1 && (
        <section className="card form-sec review">
          <h4><Shield /> Check before you {goesToReview ? 'submit' : 'save'}</h4>
          <ul>
            {review.map(([i, name, values]) => (
              <li key={name}>
                <div><span>{name}</span><b>{values.filter(Boolean).join(' · ') || 'Not given'}</b></div>
                <button type="button" className="btn btn-xs btn-outline" onClick={() => jump(i)} aria-label={`Edit ${name}`}><Edit /> Edit</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      </motion.div>

      <div className="form-actions">
        <button type="button" className="btn btn-outline" onClick={() => goTo(step - 1)} disabled={step === 0}><ChevronLeft /> Previous</button>
        <div className="row" style={{ gap: 10 }}>
          {step < STEPS.length - 1 && <button type="button" className="btn btn-dark" onClick={() => goTo(step + 1)}>Continue <ArrowRight /></button>}
          {(editing || step === STEPS.length - 1) && (
            <button type="submit" className="btn btn-primary" disabled={!!busy || uploading}>
              {busy ? <><span className="spinner" /> {busy}</> : uploading ? 'Photos uploading…' : submitLabel}
            </button>
          )}
        </div>
      </div>
      </div>
      <ListingPreview form={f} editing={editing} documents={files.length} onJump={jump} />
      </div>
    </form>
  );
}

/** Documents chosen before the listing exists. */
function PendingDocuments({ files, onChange }) {
  const [type, setType] = useState('');
  const [error, setError] = useState('');
  const label = (t) => DOCUMENT_TYPES.find(([k]) => k === t)?.[1] || t;
  function add(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!type) { setError('Choose the type of document first'); return; }
    if (file.size > MAX_DOCUMENT_BYTES) { setError('Documents can be up to 8 MB'); return; }
    setError('');
    onChange([...files, { type, file }]);
    setType('');
  }
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="form-grid">
        <Field label="Type of document">
          <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type of document">
            <option value="">Select</option>
            {DOCUMENT_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="File" hint="PDF, JPG, PNG or WEBP · up to 8 MB">
          <input className="input" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={add} aria-label="Document file" />
        </Field>
      </div>
      {error && <Notice type="err">{error}</Notice>}
      <ul className="doc-list">
        {files.map((d, i) => (
          <li key={`${d.file.name}-${i}`}>
            <div><div className="strong">{label(d.type)}</div><div className="tiny muted">{d.file.name}</div></div>
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => onChange(files.filter((_, k) => k !== i))} aria-label={`Remove ${d.file.name}`}><X /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Mirror of the server-side extractor, just enough for the local preview. */
function previewSrc(value) {
  const raw = String(value || '').trim();
  const m = raw.match(/<iframe[^>]*\ssrc\s*=\s*["']([^"']+)["']/i);
  const src = (m ? m[1] : raw).trim();
  return /^https?:\/\//i.test(src) ? src : '';
}

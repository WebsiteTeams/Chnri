import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { resumeStep, uploadSlots, identityReady, missingQualification, currentDoc } from '../src/utils/serviceProvider.js';
import { toForm, toPayload, previewSite, brandColours, sectionsOf, seoFor, telLink, whatsappLink, webLink, OFFERING_BLANK } from '../src/utils/serviceSite.js';

const architect = { qualificationRequirement: 'required', docTypes: ['degree_certificate', 'registration_certificate'], requiredDocTypes: ['registration_certificate'] };
const contractor = { qualificationRequirement: 'optional', docTypes: ['gst_certificate', 'license_certificate'], requiredDocTypes: [] };
const cleaning = { qualificationRequirement: 'not_applicable', docTypes: [], requiredDocTypes: [] };
const identity = { individual: ['pan', 'gst_certificate'], partnership: ['pan', 'partnership_deed', 'gst_certificate'] };
const doc = (type, status = 'submitted', current = true) => ({ type, status, current });

describe('onboarding', () => {
  test('a returning applicant continues where something is still needed', () => {
    assert.equal(resumeStep({}, [], undefined), 2);
    assert.equal(resumeStep({ category: 'architect' }, [], architect), 3);
    const base = { category: 'architect', legalEntityName: 'A', identityStatus: 'submitted' };
    assert.equal(resumeStep(base, [doc('pan')], architect), 4);
    assert.equal(resumeStep(base, [doc('pan'), doc('registration_certificate')], architect), 5);
    assert.equal(resumeStep({ ...base, identityStatus: 'rejected' }, [doc('pan', 'rejected'), doc('registration_certificate')], architect), 3);
    assert.equal(resumeStep({ ...base, qualificationStatus: 'rejected' }, [doc('pan'), doc('registration_certificate', 'rejected')], architect), 4);
  });

  test('upload controls follow the business type and the profession', () => {
    assert.deepEqual(uploadSlots(architect, 'partnership', identity), {
      identity: ['pan', 'partnership_deed', 'gst_certificate'], qualification: ['degree_certificate', 'registration_certificate', 'other'],
    });
    assert.deepEqual(uploadSlots(contractor, 'individual', identity).qualification, ['license_certificate', 'other'], 'GST belongs to identity');
    assert.deepEqual(uploadSlots(cleaning, 'individual', identity), { identity: ['pan', 'gst_certificate', 'other'], qualification: [] });
  });

  test('only the current upload counts', () => {
    const docs = [doc('pan'), doc('pan', 'rejected', false)];
    assert.equal(currentDoc(docs, 'pan').status, 'submitted');
    assert.equal(identityReady(docs), true);
    assert.equal(identityReady([doc('pan', 'rejected')]), false);
    assert.deepEqual(missingQualification([doc('degree_certificate')], architect), ['registration_certificate']);
  });
});

describe('service microsite', () => {
  const form = { ...OFFERING_BLANK, title: 'Home interiors', category: 'Interior Design', features: [{ title: 'Design', text: '' }, { title: '', text: '' }] };

  test('saved values fill the form and every field is sent back', () => {
    const f = toForm({ title: 'T', tagline: null, contact: { phone: '99' }, gallery: ['/uploads/a.png'], rating: 5 });
    assert.equal(f.tagline, '');
    assert.equal(f.contact.phone, '99');
    assert.equal(f.contact.email, '');
    assert.ok(!('rating' in f));
    const body = toPayload(form);
    assert.equal(body.tagline, '');
    assert.equal(body.features.length, 1);
  });

  test('a preview never claims verification and respects a hidden phone', () => {
    const user = { name: 'Asha', phone: '9000000001' };
    const site = previewSite(form, user);
    assert.equal(site.preview, true);
    assert.equal(site.provider.verified, false);
    assert.deepEqual(site.provider.credentials, []);
    assert.equal(site.contact.phone, user.phone);
    assert.equal(previewSite({ ...form, contact: { ...form.contact, hide_account_phone: true } }, user).contact.phone, null);
  });

  test('blank lines and untouched packages or questions are not sent', () => {
    const body = toPayload({ ...OFFERING_BLANK, inclusions: ['A', '  ', ''], service_areas: [' OMR '], packages: [{ name: '', price: '', unit: '', text: '' }, { name: 'Basic', price: '10', unit: '', text: '' }], faqs: [{ question: '', answer: '' }] });
    assert.deepEqual(body.inclusions, ['A']);
    assert.deepEqual(body.service_areas, ['OMR']);
    assert.equal(body.packages.length, 1);
    assert.deepEqual(body.faqs, []);
    assert.equal(toForm({ packages: [{ name: 'Basic', price: null }] }).packages[0].price, '');
  });

  test('sections appear only when there is something to put in them', () => {
    const ids = (site) => sectionsOf(site).map((s) => s.id);
    assert.deepEqual(ids({}), ['home', 'about', 'pricing', 'contact']);
    assert.deepEqual(ids({ related: [1], features: [1], gallery: ['a'], process_steps: [1], faqs: [1] }),
      ['home', 'about', 'services', 'why', 'gallery', 'process', 'pricing', 'faq', 'contact']);
  });

  test('brand colours stay readable', () => {
    assert.equal(brandColours('#0e2a4e').onBrand, '#ffffff');
    assert.equal(brandColours('#ffee88').onBrand, '#0f1b2d');
    assert.equal(brandColours('#ffee88').accentText, '#0e2a4e');
    assert.equal(brandColours('red;background:url(x)').brand, '#0e2a4e');
  });

  test('contact links', () => {
    assert.equal(telLink('+91 98400 12345'), 'tel:+919840012345');
    assert.equal(telLink(''), null);
    assert.ok(whatsappLink('9840012345', 'x').startsWith('https://wa.me/919840012345?'));
    assert.equal(whatsappLink('12', 'x'), null);
    assert.equal(webLink('javascript:void(0)'), null);
  });

  test('search details describe only what the listing says', () => {
    const site = { slug: 'home-interiors', title: 'Home interiors', category: 'Interior Design', tagline: 'Made to fit', cover_image: '/uploads/c.png', provider: { name: 'Nila' }, contact: {} };
    const seo = seoFor(site, 'https://example.com');
    assert.equal(seo.title, 'Home interiors · Nila');
    assert.equal(seo.canonical, 'https://example.com/service/home-interiors');
    assert.equal(seo.image, 'https://example.com/uploads/c.png');
    assert.equal(seo.jsonLd.offers, undefined);
    assert.ok(!JSON.stringify(seo.jsonLd).includes('aggregateRating'));
    assert.equal(seoFor({ ...site, price_from: 500 }, 'https://example.com').jsonLd.offers.priceSpecification.minPrice, 500);
  });
});

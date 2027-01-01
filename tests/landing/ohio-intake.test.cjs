const test = require('node:test');
const assert = require('node:assert/strict');
const {prepare, deliver, C} = require('../../integration/resimpli-intake/ppc-resimpli.cjs');
const {fields} = require('../../sell-your-house/florida/intake-core.js');

const now = Date.parse('2026-12-28T00:00:00Z');
const at = new Date(now).toISOString();
const oid = n => n.toString(16).padStart(24, '0');
const propertyMarkets = {akron: '44320', cleveland: '44101', toledo: '43605'};
const success = data => ({statusCode: 200, type: 'SUCCESS', data});
const list = items => success({page: 1, limit: 100, count: items.length, items});

function payload(market, zip) {
  const values = {
    market, address: '101 Test Fixture Avenue', city: market, zip, name: 'Sample Seller',
    phone: '2165550100', email: '', ownership: 'I own the property', condition: 'Needs some updating',
    timeline: 'Within 30 days', contact_permission: true
  };
  return {schema: 'mh-ppc-intake-v1', event_id: 'aa905a57-17f2-4f4a-8ccc-867aa14f9003',
    fields: fields(values, {gclid: 'MOCK_NOT_FOR_EXPORT'}, at, '/sell-your-house/ohio/', {}, 'ohio')};
}

function provider(enquiry, overrides = {}) {
  const id = oid(99);
  const activities = [];
  let record;
  let writes = 0;
  async function api(path, params) {
    switch (path) {
      case 'lead/list': return list(record ? [{...record, type: 'Lead'}] : []);
      case 'lead/add':
        writes++;
        assert.deepEqual(params, enquiry.create);
        record = {_id: id, ...params};
        activities.push({_id: oid(100), subModuleId: id, activityType: 8, isDeleted: false,
          isEnabled: true, createdAt: now, comment: params.comment});
        return success(record);
      case 'lead/details':
        return success({leadData: {...record, isDeleted: false, contactData: [enquiry.contact], ...overrides}});
      case 'activity/list': return list(activities);
      default: throw new Error('Unexpected provider call');
    }
  }
  return {api, get writes() { return writes; }};
}

for (const [market, zip] of Object.entries(propertyMarkets)) {
  test(`Ohio ${market} uses Website PPC and verifies one provider receipt`, async () => {
    const data = payload(market, zip);
    assert.throws(() => prepare(data, now, {productionEnabled: true}), /OHIO_ROUTE_HOLD/);
    const enquiry = prepare(data, now, {productionEnabled: true, ohioEnabled: true});
    assert.equal(enquiry.create.marketId, C.market);
    assert.equal(enquiry.create.marketingCampignId, C.ppcCampaign);
    assert.equal(enquiry.details.attribution.gclid, 'MOCK_NOT_FOR_EXPORT');
    const stub = provider(enquiry);
    const result = await deliver(enquiry, stub.api, {writeEnabled: true});
    assert.equal(result.delivery_state, 'crm_created_verified');
    assert.equal(result.google_export_allowed, false);
    assert.equal((await deliver(enquiry, stub.api, {writeEnabled: true})).duplicate, true);
    assert.equal(stub.writes, 1);
  });
}

test('Ohio rejects a non-Ohio address or the wrong provider campaign', async () => {
  const data = payload('akron', '44320');
  assert.throws(() => prepare(payload('akron', '33432'), now, {productionEnabled: true, ohioEnabled: true}), /INVALID_ENQUIRY/);
  const enquiry = prepare(data, now, {productionEnabled: true, ohioEnabled: true});
  const stub = provider(enquiry, {marketingCampignId: C.qaCampaign});
  assert.equal((await deliver(enquiry, stub.api, {writeEnabled: true})).delivery_state, 'uncertain_review_required');
});

test('Ohio QA requires the private switch and exact reserved property, without export', async () => {
  const qa = payload('akron', '44320');
  Object.assign(qa, {test_mode:'synthetic_qa', qa_destination:'production_ppc'});
  Object.assign(qa.fields, {first_name:'MaliHausQA', last_name:'DoNotContact',
    address:'181 MaliHaus QA Akron Test Lane', city:'Akron', phone:'+12025550189', email:'malihaus-launch-qa-20261116@example.com'});
  const summary=qa.fields.conversation_summary;
  const details=JSON.parse(summary.slice(summary.indexOf('{')));
  Object.assign(details,{property_address:qa.fields.address,city:'Akron',attribution:{gclid:'QA_OHIO_ROUTING'}});
  qa.fields.conversation_summary='Ohio cash-offer enquiry\n'+JSON.stringify(details);
  assert.throws(()=>prepare(qa,now,{productionEnabled:true,ohioEnabled:true}),/OHIO_QA_HOLD/);
  const fixture=prepare(qa,now,{ohioQaEnabled:true});
  assert.equal(fixture.qa,true);
  assert.equal(fixture.create.marketingCampignId,C.ppcCampaign);
  assert.equal(fixture.google_export_allowed,false);
  assert.match(fixture.comment,/SYNTHETIC MALIHAUS QA/);
  const stub=provider(fixture);
  assert.equal((await deliver(fixture,stub.api,{writeEnabled:true})).delivery_state,'crm_created_verified');
  qa.fields.email='malihaus-test@example.com';
  assert.throws(()=>prepare(qa,now,{ohioQaEnabled:true}),/OHIO_QA_HOLD/);
  qa.fields.address='184 MaliHaus QA Akron Test Lane';
  qa.fields.phone='+12025550191';
  details.property_address=qa.fields.address;
  qa.fields.conversation_summary='Ohio cash-offer enquiry\n'+JSON.stringify(details);
  assert.throws(()=>prepare(qa,now,{ohioQaEnabled:true}),/OHIO_QA_HOLD/);
  qa.fields.email='malihaus-akron-qa-20270101@example.com';
  assert.throws(()=>prepare(qa,now,{ohioEnabled:true}),/OHIO_QA_HOLD/);
  const fresh=prepare(qa,now,{ohioQaEnabled:true});
  assert.notEqual(fresh.queue_key,fixture.queue_key);
  assert.equal((await deliver(fresh,provider(fresh).api,{writeEnabled:true})).delivery_state,'crm_created_verified');
});

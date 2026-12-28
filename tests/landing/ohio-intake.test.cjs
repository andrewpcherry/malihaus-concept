const test = require('node:test');
const assert = require('node:assert/strict');
const {prepare, deliver, C} = require('../../integration/resimpli-intake/ppc-resimpli.cjs');
const {fields} = require('../../sell-your-house/florida/intake-core.js');

const now = Date.parse('2026-12-28T00:00:00Z');
const at = new Date(now).toISOString();
const oid = n => n.toString(16).padStart(24, '0');
const propertyMarkets = {akron: '44320', cleveland: '44101', toledo: '43605'};
const ohioRoutes = Object.fromEntries(Object.keys(propertyMarkets).map((city, index) => [city, {
  campaignId: oid(10 + index), marketId: oid(20 + index), pipelineId: oid(30), statusId: oid(31)
}]));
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
  test(`Ohio ${market} requires an isolated route and verifies one provider receipt`, async () => {
    const data = payload(market, zip);
    assert.throws(() => prepare(data, now, {productionEnabled: true}), /OHIO_ROUTE_HOLD/);
    const enquiry = prepare(data, now, {productionEnabled: true, ohioRoutes});
    assert.equal(enquiry.create.marketId, ohioRoutes[market].marketId);
    assert.equal(enquiry.create.marketingCampignId, ohioRoutes[market].campaignId);
    assert.equal(enquiry.details.attribution.gclid, 'MOCK_NOT_FOR_EXPORT');
    const stub = provider(enquiry);
    const result = await deliver(enquiry, stub.api, {writeEnabled: true});
    assert.equal(result.delivery_state, 'crm_created_verified');
    assert.equal(result.google_export_allowed, false);
    assert.equal((await deliver(enquiry, stub.api, {writeEnabled: true})).duplicate, true);
    assert.equal(stub.writes, 1);
  });
}

test('Ohio rejects the Florida default, non-Ohio address and wrong provider campaign', async () => {
  const data = payload('akron', '44320');
  const invalid = {akron: {...ohioRoutes.akron, marketId: C.market}};
  assert.throws(() => prepare(data, now, {productionEnabled: true, ohioRoutes: invalid}), /OHIO_ROUTE_HOLD/);
  assert.throws(() => prepare(payload('akron', '33432'), now, {productionEnabled: true, ohioRoutes}), /INVALID_ENQUIRY/);
  const enquiry = prepare(data, now, {productionEnabled: true, ohioRoutes});
  const stub = provider(enquiry, {marketingCampignId: C.ppcCampaign});
  assert.equal((await deliver(enquiry, stub.api, {writeEnabled: true})).delivery_state, 'uncertain_review_required');
});

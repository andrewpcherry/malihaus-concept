const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {prepare,deliver,C,hash,verifyLead}=require('../../integration/resimpli-intake/ppc-resimpli.cjs');
const raw=JSON.parse(fs.readFileSync(__dirname+'/fixtures/ppc-recovery.json'));
const now=Date.parse('2026-11-16T19:00:00Z'),e=()=>prepare(structuredClone(raw),now);
const id='6af9ed8801d4b214e9ddaf55';
const ok=data=>({statusCode:200,type:'SUCCESS',data});
const list=items=>ok({page:1,limit:100,count:items.length,items});
function mock({failRead=false,wrongContact=false,wrongAddress=false,ambiguous=false,timeout=false,reject=false,missingReceipt=false,afterWriteReadFail=false,preexisting=[],newProperty=false}={}){
 let writes=0,created=false;const notes=structuredClone(preexisting),calls=[];
 const api=async(path,b)=>{calls.push({path,body:b});if(failRead&&!writes)throw Error('network');
  if(path==='lead/list')return list(newProperty&&!created?[]:[{_id:id,address:e().address,type:'Lead'},...(ambiguous?[{_id:'6af9ed8801d4b214e9ddaf56',address:e().address,type:'Lead'}]:[])]);
  if(path==='lead/details')return ok({leadData:{_id:id,isDeleted:false,address:wrongAddress?'Other':e().address,marketId:C.market,pipelineId:C.pipeline,isClosedManually:false,marketingCampignId:C.qaCampaign,isHotLead:false,contactData:[{...e().contact,firstName:wrongContact?'Wrong':e().contact.firstName}]}});
  if(path==='activity/list'){if(writes&&afterWriteReadFail)throw Error('network');return list(notes);}
  if(path==='activity/add'||path==='lead/add'){writes++;if(timeout)throw Error('timeout');if(reject)return {statusCode:400,type:'ERROR'};created=true;if(!missingReceipt)notes.push({_id:'6afb3b352b2b4c637af0aeb1',subModuleId:id,activityType:8,isDeleted:false,isEnabled:true,createdAt:now,comment:b.comment});return path==='activity/add'?ok({_id:notes.at(-1)?._id}):ok({_id:id,address:e().address,marketingCampignId:C.qaCampaign,pipelineId:C.pipeline,mainStatusId:C.status,isHotLead:false});}
  throw Error('unexpected request');
 };return {api,calls,notes,get writes(){return writes;}};
}
test('recovery preserves the original browser summary, consent times and attribution without GHL',()=>{const a=e();assert.equal(a.original_enquiry_at,'2026-11-16T17:03:35.997Z');assert.equal(a.details.attribution.gclid,'QA_BROWSER_20261117');assert.equal(a.google_export_allowed,false);assert.equal(JSON.stringify(a).includes('ghl'),false);assert.equal(a.enquiry_sha256,'b3f207edf857ac7719a92faf22cbdc71b4ae49208004a16a1baf6997d179a61f');});
test('production, forged QA and modified historical recovery stop before any request',()=>{for(const change of [p=>delete p.test_mode,p=>p.fields.phone='+14079173347',p=>p.event_id='bad',p=>p.fields.conversation_summary=p.fields.conversation_summary.replace('Needs major repairs','Move-in ready'),p=>p.recovery_of='unknown']){const p=structuredClone(raw);change(p);assert.throws(()=>prepare(p,now));}});
test('known exact property and matching contact append once without replacing stage, owner or campaign',async()=>{const m=mock();const r=await deliver(e(),m.api,{writeEnabled:true});assert.equal(r.delivery_state,'crm_existing_enquiry_appended_verified');assert.equal(m.writes,1);assert.deepEqual(m.calls.filter(x=>x.path.endsWith('/add')).map(x=>x.path),['activity/add']);assert.deepEqual(Object.keys(m.calls.find(x=>x.path==='activity/add').body).sort(),['comment','moduleId','subModuleId']);});
test('successful event replay reads its original activity and does not append again',async()=>{const m=mock();await deliver(e(),m.api,{writeEnabled:true});const r=await deliver(e(),m.api,{writeEnabled:true});assert.equal(r.delivery_state,'crm_existing_receipt_verified');assert.equal(r.duplicate,true);assert.equal(m.writes,1);});
test('cross-device equivalent enquiry uses original activity without another write',async()=>{const m=mock();await deliver(e(),m.api,{writeEnabled:true});const p=structuredClone(raw);p.event_id='aa905a57-17f2-4f4a-8ccc-867aa14f9003';const r=await deliver(prepare(p,now),m.api,{writeEnabled:true});assert.equal(r.duplicate,true);assert.equal(m.writes,1);});
test('same event ID with changed content is held instead of silently accepting prior receipt',async()=>{const m=mock();await deliver(e(),m.api,{writeEnabled:true});const p=structuredClone(raw);delete p.recovery_of;p.fields.conversation_summary=p.fields.conversation_summary.replace('Needs major repairs','Move-in ready').replace('QA_BROWSER_20261117','QA_DIRECT_20261117');p.fields.property_condition='Move-in ready';const r=await deliver(prepare(p,now),m.api,{writeEnabled:true});assert.equal(r.error_code,'EVENT_CONTENT_CONFLICT');assert.equal(m.writes,1);});
for(const [name,option,code] of [['contact mismatch','wrongContact','EXISTING_CONTACT_MISMATCH'],['address mismatch','wrongAddress','EXISTING_PROPERTY_REVIEW_REQUIRED'],['ambiguous matches','ambiguous','MULTIPLE_EXACT_PROPERTIES'],['lookup unavailable','failRead','READ_OR_VALIDATION_ERROR']])test(name+' never writes',async()=>{const m=mock({[option]:true});const r=await deliver(e(),m.api,{writeEnabled:true});assert.equal(r.error_code,code);assert.equal(m.writes,0);});
for(const option of ['timeout','reject','missingReceipt','afterWriteReadFail'])test(option+' returns review, no retry and no conversion',async()=>{const m=mock({[option]:true});const r=await deliver(e(),m.api,{writeEnabled:true});assert.equal(r.delivery_state,'uncertain_review_required');assert.equal(m.writes,1);assert.equal(r.retry_allowed,false);assert.equal(r.google_export_allowed,false);});
test('reconcile-only checks missing receipt without retrying the write',async()=>{const m=mock();const r=await deliver(e(),m.api,{writeEnabled:true,reconcileOnly:true});assert.equal(r.error_code,'NO_PRIOR_RECEIPT_NO_RETRY');assert.equal(m.writes,0);});
test('write hold still permits diagnostic reads but makes no change',async()=>{const m=mock();assert.equal((await deliver(e(),m.api)).delivery_state,'delivery_hold');assert.equal(m.writes,0);});
test('new property creates once, verifies contact and reads the saved activity',async()=>{const m=mock({newProperty:true});const r=await deliver(e(),m.api,{writeEnabled:true});assert.equal(r.delivery_state,'crm_created_verified');assert.equal(m.writes,1);assert.equal(m.calls.find(x=>x.path.endsWith('/add')).path,'lead/add');});
test('partial/paginated history fails closed before append',async()=>{const m=mock();const api=async(p,b)=>p==='activity/list'?ok({page:1,limit:100,count:101,items:[]}):m.api(p,b);assert.equal((await deliver(e(),api,{writeEnabled:true})).error_code,'INCOMPLETE_READ');assert.equal(m.writes,0);});

test('expired stored enquiries remain eligible only for a read-only reconciliation',()=>{const late=Date.parse('2026-11-19T19:00:00Z');assert.throws(()=>prepare(raw,late),/INVALID_ENQUIRY/);const old=prepare(raw,late,{allowStaleReadOnly:true});assert.equal(old.original_enquiry_at,'2026-11-16T17:03:35.997Z');});

function notificationFixture(){const p=structuredClone(raw);delete p.recovery_of;p.qa_destination='production_ppc';const d=JSON.parse(p.fields.conversation_summary.slice(p.fields.conversation_summary.indexOf('{')));d.property_address='131 MaliHaus QA Notification Test Lane';d.attribution.gclid='QA_DIRECT_20261117';p.fields.address=d.property_address;p.fields.conversation_summary='Florida cash-offer enquiry\n'+JSON.stringify(d);return p;}
test('production-notification QA requires its own enable gate and two reserved synthetic properties',()=>{const p=notificationFixture();assert.throws(()=>prepare(p,now),/PRODUCTION_QA_HOLD/);const n=prepare(p,now,{productionQaEnabled:true});assert.equal(n.destinationCampaign,C.ppcCampaign);assert.equal(n.create.marketingCampignId,C.ppcCampaign);assert.equal(n.qa,true);assert.equal(n.google_export_allowed,false);assert.match(n.comment,/DO NOT CONTACT/);p.fields.address='Other';assert.throws(()=>prepare(p,now,{productionQaEnabled:true}),/MISMATCH|HOLD/);});
test('production-notification QA cannot expand identity, consent or addresses',()=>{for(const change of [p=>p.fields.phone='+14079173347',p=>{const d=JSON.parse(p.fields.conversation_summary.split('\n').slice(1).join('\n'));d.measurement_choice.advertising=true;p.fields.conversation_summary='Florida cash-offer enquiry\n'+JSON.stringify(d)},p=>p.qa_destination='other']){const p=notificationFixture();change(p);assert.throws(()=>prepare(p,now,{productionQaEnabled:true}));}});
test('QA readback requires the exact campaign selected by the bounded route',()=>{const n=prepare(notificationFixture(),now,{productionQaEnabled:true});const l={_id:id,isDeleted:false,address:n.address,marketId:C.market,pipelineId:C.pipeline,isClosedManually:false,marketingCampignId:C.ppcCampaign,isHotLead:false,contactData:[n.contact]};assert.equal(verifyLead(n,id,ok({leadData:l}))._id,id);l.marketingCampignId=C.qaCampaign;assert.throws(()=>verifyLead(n,id,ok({leadData:l})),/QA_DESTINATION_MISMATCH/);});

test('final team QA property stays privately gated and ordinary delivery remains held',()=>{const p=notificationFixture();const d=JSON.parse(p.fields.conversation_summary.split('\n').slice(1).join('\n'));d.property_address='133 MaliHaus QA Team Acceptance Lane';p.fields.address=d.property_address;p.fields.conversation_summary='Florida cash-offer enquiry\n'+JSON.stringify(d);assert.throws(()=>prepare(p,now),/PRODUCTION_QA_HOLD/);const n=prepare(p,now,{productionQaEnabled:true});assert.equal(n.create.marketingCampignId,C.ppcCampaign);assert.equal(n.google_export_allowed,false);assert.equal(n.create.isHotLead,false);delete p.test_mode;assert.throws(()=>prepare(p,now,{productionQaEnabled:true}),/PRODUCTION_QA_HOLD/);});

test('verified PPC existing-property enquiry adds the team alert marker once and replay sends no alert',async()=>{
 const n=e();n.destinationCampaign=C.ppcCampaign;const m=mock();let alerts=0;
 const api=async(path,b)=>{if(path==='lead/addTag'){alerts++;assert.deepEqual(b,{leadId:id,tagIds:[C.repeatTag]});return ok({});}const r=await m.api(path,b);if(path==='lead/details')r.data.leadData.marketingCampignId=C.ppcCampaign;return r;};
 assert.equal((await deliver(n,api,{writeEnabled:true})).delivery_state,'crm_existing_enquiry_appended_verified');assert.equal(alerts,1);
 assert.equal((await deliver(n,api,{writeEnabled:true})).delivery_state,'crm_existing_receipt_verified');assert.equal(m.writes,1);assert.equal(alerts,1);
});

test('public intake accepts Qadir and rejects explicit test identities', () => {
 const payload = structuredClone(raw);
 delete payload.test_mode;
 delete payload.recovery_of;
 Object.assign(payload.fields, {first_name: 'Amina', last_name: 'Qadir', email: ''});
 const validate = () => prepare(payload, now, {productionEnabled: true});
 assert.equal(validate().contact.lastName, 'Qadir');
 for (const lastName of ['QA', 'MaliHausQA', 'Do Not Contact']) {
  payload.fields.last_name = lastName;
  assert.throws(validate, /PRODUCTION_DELIVERY_HOLD/);
 }
});

test('a newly created public lead with a reused phone contact needs an exact activity receipt', async () => {
 const enquiry = {...e(), qa: false};
 enquiry.create.comment = enquiry.create.comment.replace('&quot;synthetic_qa&quot;:true', '&quot;synthetic_qa&quot;:false');
 const run = (missingReceipt) => deliver(enquiry, mock({newProperty:true, wrongContact:true, missingReceipt}).api, {writeEnabled:true});
 assert.equal((await run(false)).delivery_state, 'crm_created_verified');
 assert.equal((await run(true)).delivery_state, 'uncertain_review_required');
});

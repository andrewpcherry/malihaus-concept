'use strict';

const form = document.querySelector('#property-preview');
const market = document.querySelector('#market');
const result = document.querySelector('#result');
const submit = form.querySelector('button[type=submit]');
const notice = document.querySelector('#intake-status');
const intake = window.MHIntake;
const selectedMarket = new URLSearchParams(window.location.search).get('market');
const marketNames = {akron: 'Akron area', cleveland: 'Cleveland area', toledo: 'Toledo area'};
const preset = Object.hasOwn(marketNames, selectedMarket) ? selectedMarket : '';

market.value = preset;
submit.disabled = !intake || (intake.production && !intake.live);
if (intake?.production) {
  submit.textContent = 'Request a property review';
  notice.hidden = intake.live;
  notice.textContent = 'Online enquiries are temporarily unavailable.';
}
const call = document.createElement('a');
call.hidden = true;
notice.before(call);
function syncPhone() {
  const route = window.MHIntegration?.phoneByMarket?.[market.value];
  call.hidden = !intake?.live || !/^\+1\d{10}$/.test(route || '');
  if (call.hidden) return call.removeAttribute('href');
  call.href = 'tel:' + route;
  call.textContent = 'Call the MaliHaus team';
}
market.addEventListener('change', syncPhone);
syncPhone();

for (const id of ['phone', 'zip', 'name']) {
  const field = document.getElementById(id);
  field.addEventListener('input', () => field.setCustomValidity(''));
}
let busy = false;
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || submit.disabled || !form.reportValidity()) return;
  const values = Object.fromEntries(['market','address','city','zip','ownership','condition','timeline','name','phone','email']
    .map(id => [id, document.getElementById(id).value.trim()]));
  values.contact_permission = document.getElementById('consent').checked;
  const errors = {
    zip: !/^(43|44|45)\d{3}$/.test(values.zip) && 'Enter a five-digit Ohio ZIP code.',
    name: values.name.split(/\s+/).length < 2 && 'Enter your first and last name.',
    phone: !/^1?\d{10}$/.test(values.phone.replace(/\D/g, '')) && 'Enter a ten-digit US phone number.'
  };
  for (const [id, error] of Object.entries(errors)) {
    if (error) {
      const field = document.getElementById(id);
      field.setCustomValidity(error);
      field.reportValidity();
      return;
    }
  }
  busy = true;
  submit.disabled = true;
  result.hidden = false;
  result.textContent = intake.live ? 'Checking that we received your enquiry…' : 'Checking preview…';
  try {
    const receipt = await intake.send(values);
    if (receipt.preview) {
      result.textContent = `Preview complete for ${marketNames[values.market]}. No enquiry was sent.`;
    } else if (receipt.accepted && receipt.crm_verified) {
      window.MHMeasurement?.leadAccepted(receipt);
      result.textContent = 'Your enquiry was received. The MaliHaus team will review your details.';
    } else {
      throw new Error('Delivery could not be confirmed.');
    }
    form.reset();
    market.value = preset;
    syncPhone();
  } catch (error) {
    result.textContent = error.message || 'Delivery could not be confirmed.';
  } finally {
    busy = false;
    submit.disabled = false;
    result.focus();
  }
});

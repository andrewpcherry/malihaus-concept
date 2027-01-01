// The consented base tag can load while delivery is held. Conversion events
// still require a verified, nonduplicate CRM receipt.
window.MHIntegration = Object.freeze({
  region: 'ohio',
  allowedOrigins: ['https://www.malihaus.com', 'https://malihaus.com'],
  deliveryEnabled: false,
  downstreamResimpliVerified: false,
  intakeEndpoint: 'https://malihaus-lead-intake.andrew-1ee.workers.dev/api/intake',
  measurementEnabled: true,
  gtmContainerId: '',
  ga4MeasurementId: '',
  googleAdsConversion: 'AW-18565672610/xquSCJiP9bgdEKLd5pRF',
  phoneByMarket: Object.freeze({akron:'+14079173347',cleveland:'+14079173347',toledo:'+14079173347'})
});

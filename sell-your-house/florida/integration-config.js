/* Public configuration only. Never put a REsimpli API key in this file.
 * Google IDs verified in the owning client accounts on November 15, 2026.
 */
window.MHIntegration = Object.freeze({
  // Keep public intake closed until the Zapier/REsimpli journey is verified.
  deliveryEnabled: true,
  measurementEnabled: true,
  allowedOrigins: ['https://www.malihaus.com','https://malihaus.com','https://getoffer.malihaus.com'],
  // Private relay required. Never publish a Zapier catch URL or REsimpli key.
  intakeEndpoint: 'https://malihaus-lead-intake.andrew-1ee.workers.dev/api/intake',
  gtmContainerId: 'GTM-PBSJTR3X',
  ga4MeasurementId: 'G-C80CNLCS5Y',
  googleAdsConversion: 'AW-18565672610/xquSCJiP9bgdEKLd5pRF',
  downstreamResimpliVerified: true
});

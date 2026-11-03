/**
 * Rewrites every <a href="..."> in an email to route through the click
 * tracker first, and appends an invisible tracking pixel at the end for
 * opens. Simple regex-based rewriting — good enough for the plain HTML
 * this app generates (templates and AI-drafted emails alike), not a full
 * HTML parser.
 */
export function injectTracking(html, { workerUrl, companyId, leadId, templateId, campaignId }) {
  const trackedHtml = (html || '').replace(
    /href=(["'])(https?:\/\/[^"']+)\1/gi,
    (match, quote, originalUrl) => {
      const trackedUrl = `${workerUrl}/track/click?url=${encodeURIComponent(originalUrl)}&companyId=${companyId}&leadId=${leadId}${campaignId ? `&campaignId=${campaignId}` : ''}`;
      return `href=${quote}${trackedUrl}${quote}`;
    }
  );

  const pixelUrl = `${workerUrl}/track/open?companyId=${companyId}&leadId=${leadId}&templateId=${templateId || ''}${campaignId ? `&campaignId=${campaignId}` : ''}`;
  const pixelTag = `<img src="${pixelUrl}" width="1" height="1" style="display:none" alt="" />`;

  return `${trackedHtml}\n${pixelTag}`;
}

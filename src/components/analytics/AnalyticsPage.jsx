import { useMemo, useState } from 'react';
import Papa from 'papaparse';
import { Download, Mail, MousePointerClick, Send, FileText, FileSpreadsheet, Loader2 } from 'lucide-react';
import Topbar from '../layout/Topbar';
import { useLeads } from '../../hooks/useLeads';
import { useConsultants } from '../../hooks/useConsultants';
import { useEmailPerformance } from '../../hooks/useEmailPerformance';
import { useCampaigns } from '../../hooks/useCampaigns';
import { useCampaignPerformance } from '../../hooks/useCampaignPerformance';

const SOURCE_LABELS = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  website: 'Website',
  whatsapp: 'WhatsApp',
  referral: 'Referrals',
  walkin: 'Walk-in'
};

export default function AnalyticsPage() {
  const { leads, loading: leadsLoading } = useLeads();
  const { consultants, loading: consultantsLoading } = useConsultants();
  const { counts: emailCounts, loading: emailLoading } = useEmailPerformance();
  const { campaigns, loading: campaignsLoading } = useCampaigns();
  const { byCampaign, loading: campaignPerfLoading } = useCampaignPerformance();
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  const sourcePerformance = useMemo(() => {
    const bySource = {};
    leads.forEach((lead) => {
      const source = lead.source || 'unknown';
      if (!bySource[source]) bySource[source] = { total: 0, closed: 0 };
      bySource[source].total += 1;
      if (lead.status === 'closed') bySource[source].closed += 1;
    });
    return Object.entries(bySource)
      .map(([source, data]) => ({
        source,
        total: data.total,
        closed: data.closed,
        conversionRate: data.total ? Math.round((data.closed / data.total) * 100) : 0
      }))
      .sort((a, b) => b.total - a.total);
  }, [leads]);

  const consultantPerformance = useMemo(() => {
    return consultants
      .map((c) => {
        const assigned = leads.filter((l) => l.assignedConsultantId === c.id);
        const closed = assigned.filter((l) => l.status === 'closed');
        return {
          name: c.name,
          assigned: assigned.length,
          closed: closed.length,
          conversionRate: assigned.length ? Math.round((closed.length / assigned.length) * 100) : 0
        };
      })
      .sort((a, b) => b.assigned - a.assigned);
  }, [consultants, leads]);

  const campaignPerformance = useMemo(() => {
    return campaigns
      .filter((c) => c.status === 'sent')
      .map((c) => {
        const perf = byCampaign[c.id] || { sent: 0, opened: 0, clicked: 0 };
        return {
          name: c.name,
          sent: perf.sent,
          opened: perf.opened,
          clicked: perf.clicked,
          openRate: perf.sent ? Math.round((perf.opened / perf.sent) * 100) : 0,
          clickRate: perf.sent ? Math.round((perf.clicked / perf.sent) * 100) : 0
        };
      });
  }, [campaigns, byCampaign]);

  const openRate = emailCounts.sent ? Math.round((emailCounts.opened / emailCounts.sent) * 100) : 0;
  const clickRate = emailCounts.sent ? Math.round((emailCounts.clicked / emailCounts.sent) * 100) : 0;

  function buildRows() {
    return [
      { section: 'Email Performance', metric: 'Sent', value: emailCounts.sent },
      { section: 'Email Performance', metric: 'Opened', value: emailCounts.opened },
      { section: 'Email Performance', metric: 'Clicked', value: emailCounts.clicked },
      { section: 'Email Performance', metric: 'Open Rate %', value: openRate },
      { section: 'Email Performance', metric: 'Click Rate %', value: clickRate },
      ...sourcePerformance.map((s) => ({
        section: 'Lead Source Performance',
        metric: SOURCE_LABELS[s.source] || s.source,
        value: `${s.total} leads, ${s.closed} closed, ${s.conversionRate}% conversion`
      })),
      ...consultantPerformance.map((c) => ({
        section: 'Consultant Performance',
        metric: c.name,
        value: `${c.assigned} assigned, ${c.closed} closed, ${c.conversionRate}% conversion`
      })),
      ...campaignPerformance.map((c) => ({
        section: 'Campaign Performance',
        metric: c.name,
        value: `${c.sent} sent, ${c.opened} opened (${c.openRate}%), ${c.clicked} clicked (${c.clickRate}%)`
      }))
    ];
  }

  function handleExportCSV() {
    const csv = Papa.unparse(buildRows());
    downloadBlob(csv, 'text/csv', 'csv');
  }

  async function handleExportPDF() {
    setExportingPdf(true);
    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable')
      ]);

      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text('LeadFlow Analytics', 14, 18);
      doc.setFontSize(10);
      doc.setTextColor(120);
      doc.text(new Date().toLocaleDateString(), 14, 24);

      let cursorY = 32;

      autoTable(doc, {
        startY: cursorY,
        head: [['Email Performance', '']],
        body: [
          ['Sent', String(emailCounts.sent)],
          ['Opened', String(emailCounts.opened)],
          ['Clicked', String(emailCounts.clicked)],
          ['Open Rate', `${openRate}%`],
          ['Click Rate', `${clickRate}%`]
        ]
      });
      cursorY = doc.lastAutoTable.finalY + 10;

      if (sourcePerformance.length) {
        autoTable(doc, {
          startY: cursorY,
          head: [['Source', 'Leads', 'Closed', 'Conversion']],
          body: sourcePerformance.map((s) => [
            SOURCE_LABELS[s.source] || s.source,
            String(s.total),
            String(s.closed),
            `${s.conversionRate}%`
          ])
        });
        cursorY = doc.lastAutoTable.finalY + 10;
      }

      if (consultantPerformance.length) {
        autoTable(doc, {
          startY: cursorY,
          head: [['Consultant', 'Assigned', 'Closed', 'Conversion']],
          body: consultantPerformance.map((c) => [c.name, String(c.assigned), String(c.closed), `${c.conversionRate}%`])
        });
        cursorY = doc.lastAutoTable.finalY + 10;
      }

      if (campaignPerformance.length) {
        autoTable(doc, {
          startY: cursorY,
          head: [['Campaign', 'Sent', 'Opened', 'Clicked', 'Open Rate', 'Click Rate']],
          body: campaignPerformance.map((c) => [
            c.name,
            String(c.sent),
            String(c.opened),
            String(c.clicked),
            `${c.openRate}%`,
            `${c.clickRate}%`
          ])
        });
      }

      doc.save(`leadflow-analytics-${new Date().toISOString().slice(0, 10)}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleExportExcel() {
    setExportingExcel(true);
    try {
      const ExcelJS = await import('exceljs');
      const workbook = new ExcelJS.Workbook();

      const emailSheet = workbook.addWorksheet('Email Performance');
      emailSheet.columns = [{ header: 'Metric', key: 'metric', width: 20 }, { header: 'Value', key: 'value', width: 15 }];
      emailSheet.addRows([
        { metric: 'Sent', value: emailCounts.sent },
        { metric: 'Opened', value: emailCounts.opened },
        { metric: 'Clicked', value: emailCounts.clicked },
        { metric: 'Open Rate %', value: openRate },
        { metric: 'Click Rate %', value: clickRate }
      ]);

      const sourceSheet = workbook.addWorksheet('Lead Sources');
      sourceSheet.columns = [
      { header: 'Source', key: 'source', width: 16 },
      { header: 'Leads', key: 'total', width: 10 },
      { header: 'Closed', key: 'closed', width: 10 },
      { header: 'Conversion %', key: 'conversionRate', width: 14 }
    ];
    sourceSheet.addRows(sourcePerformance.map((s) => ({ ...s, source: SOURCE_LABELS[s.source] || s.source })));

    const consultantSheet = workbook.addWorksheet('Consultants');
    consultantSheet.columns = [
      { header: 'Consultant', key: 'name', width: 20 },
      { header: 'Assigned', key: 'assigned', width: 10 },
      { header: 'Closed', key: 'closed', width: 10 },
      { header: 'Conversion %', key: 'conversionRate', width: 14 }
    ];
    consultantSheet.addRows(consultantPerformance);

    if (campaignPerformance.length) {
      const campaignSheet = workbook.addWorksheet('Campaigns');
      campaignSheet.columns = [
        { header: 'Campaign', key: 'name', width: 24 },
        { header: 'Sent', key: 'sent', width: 10 },
        { header: 'Opened', key: 'opened', width: 10 },
        { header: 'Clicked', key: 'clicked', width: 10 },
        { header: 'Open Rate %', key: 'openRate', width: 14 },
        { header: 'Click Rate %', key: 'clickRate', width: 14 }
      ];
      campaignSheet.addRows(campaignPerformance);
    }

    const buffer = await workbook.xlsx.writeBuffer();
      downloadBlob(buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
    } finally {
      setExportingExcel(false);
    }
  }

  function downloadBlob(data, mimeType, extension) {
    const blob = new Blob([data], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leadflow-analytics-${new Date().toISOString().slice(0, 10)}.${extension}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const loading = leadsLoading || consultantsLoading || emailLoading || campaignsLoading || campaignPerfLoading;

  return (
    <div>
      <Topbar title="Analytics" subtitle="Performance across email, sources, campaigns, and your team" />
      <div className="p-4 sm:p-8 space-y-6">
        <div className="flex justify-end gap-2 flex-wrap">
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 text-sm border border-brand text-brand rounded-lg px-4 py-2 hover:bg-brand-gradient hover:text-white transition-colors"
          >
            <Download size={14} />
            CSV
          </button>
          <button
            onClick={handleExportPDF}
            disabled={exportingPdf}
            className="flex items-center gap-1.5 text-sm border border-brand text-brand rounded-lg px-4 py-2 hover:bg-brand-gradient hover:text-white transition-colors disabled:opacity-50"
          >
            {exportingPdf ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
            PDF
          </button>
          <button
            onClick={handleExportExcel}
            disabled={exportingExcel}
            className="flex items-center gap-1.5 text-sm border border-brand text-brand rounded-lg px-4 py-2 hover:bg-brand-gradient hover:text-white transition-colors disabled:opacity-50"
          >
            {exportingExcel ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
            Excel
          </button>
        </div>

        {loading ? (
          <p className="text-subtle text-sm">Loading analytics…</p>
        ) : (
          <>
            <div className="border border-border bg-card rounded-xl p-6">
              <h3 className="text-sm font-semibold text-ink mb-4">Email Performance</h3>
              <p className="text-xs text-subtle mb-4">
                Based on the last 1,000 timeline events — all sent email (sequences, campaigns, and manual/AI-drafted sends) combined.
              </p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <MetricTile icon={Send} label="Sent" value={emailCounts.sent} color="#3B82F6" />
                <MetricTile icon={Mail} label="Opened" value={emailCounts.opened} color="#22C55E" />
                <MetricTile icon={MousePointerClick} label="Clicked" value={emailCounts.clicked} color="#A855F7" />
                <MetricTile icon={Mail} label="Open / Click Rate" value={`${openRate}% / ${clickRate}%`} color="#F59E0B" />
              </div>
            </div>

            <div className="border border-border bg-card rounded-xl p-6">
              <h3 className="text-sm font-semibold text-ink mb-4">Lead Source Performance</h3>
              {sourcePerformance.length === 0 ? (
                <p className="text-sm text-subtle">No leads yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[400px]">
                    <thead>
                      <tr className="text-xs text-subtle uppercase tracking-wide border-b border-border">
                        <th className="text-left py-2">Source</th>
                        <th className="text-left py-2">Leads</th>
                        <th className="text-left py-2">Closed</th>
                        <th className="text-left py-2">Conversion</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sourcePerformance.map((s) => (
                        <tr key={s.source} className="border-b border-border/60 last:border-b-0">
                          <td className="py-2 text-ink capitalize">{SOURCE_LABELS[s.source] || s.source}</td>
                          <td className="py-2 text-ink">{s.total}</td>
                          <td className="py-2 text-ink">{s.closed}</td>
                          <td className="py-2 text-brand-light font-medium">{s.conversionRate}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="border border-border bg-card rounded-xl p-6">
              <h3 className="text-sm font-semibold text-ink mb-4">Consultant Performance</h3>
              {consultantPerformance.length === 0 ? (
                <p className="text-sm text-subtle">No consultants yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[400px]">
                    <thead>
                      <tr className="text-xs text-subtle uppercase tracking-wide border-b border-border">
                        <th className="text-left py-2">Consultant</th>
                        <th className="text-left py-2">Assigned</th>
                        <th className="text-left py-2">Closed</th>
                        <th className="text-left py-2">Conversion</th>
                      </tr>
                    </thead>
                    <tbody>
                      {consultantPerformance.map((c) => (
                        <tr key={c.name} className="border-b border-border/60 last:border-b-0">
                          <td className="py-2 text-ink">{c.name}</td>
                          <td className="py-2 text-ink">{c.assigned}</td>
                          <td className="py-2 text-ink">{c.closed}</td>
                          <td className="py-2 text-brand-light font-medium">{c.conversionRate}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="border border-border bg-card rounded-xl p-6">
              <h3 className="text-sm font-semibold text-ink mb-4">Campaign Performance</h3>
              {campaignPerformance.length === 0 ? (
                <p className="text-sm text-subtle">No sent campaigns yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[500px]">
                    <thead>
                      <tr className="text-xs text-subtle uppercase tracking-wide border-b border-border">
                        <th className="text-left py-2">Campaign</th>
                        <th className="text-left py-2">Sent</th>
                        <th className="text-left py-2">Opened</th>
                        <th className="text-left py-2">Clicked</th>
                        <th className="text-left py-2">Open Rate</th>
                        <th className="text-left py-2">Click Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {campaignPerformance.map((c) => (
                        <tr key={c.name} className="border-b border-border/60 last:border-b-0">
                          <td className="py-2 text-ink">{c.name}</td>
                          <td className="py-2 text-ink">{c.sent}</td>
                          <td className="py-2 text-ink">{c.opened}</td>
                          <td className="py-2 text-ink">{c.clicked}</td>
                          <td className="py-2 text-brand-light font-medium">{c.openRate}%</td>
                          <td className="py-2 text-brand-light font-medium">{c.clickRate}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function MetricTile({ icon: Icon, label, value, color }) {
  return (
    <div className="border border-border rounded-lg p-4">
      <div className="icon-tile w-8 h-8 mb-2" style={{ backgroundColor: `${color}22` }}>
        <Icon size={16} color={color} />
      </div>
      <p className="text-xl font-bold text-ink">{value}</p>
      <p className="text-xs text-subtle mt-0.5">{label}</p>
    </div>
  );
}

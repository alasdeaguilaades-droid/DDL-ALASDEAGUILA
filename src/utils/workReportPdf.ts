import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatCurrency,
  formatLeadershipLevelLabel,
  formatMonthLabel,
  MONTHLY_TARGETS,
  WorkReport,
} from '../types/ddl';

type DocWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

export function exportWorkReportToPdf(report: WorkReport): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter',
  }) as DocWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const monthLabel = formatMonthLabel(report.monthKey);

  const generatedDate = report.updatedAt?.toDate
    ? report.updatedAt.toDate().toLocaleDateString('es-MX', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : new Date().toLocaleDateString('es-MX');

  // Header Banner
  doc.setFillColor(11, 17, 54); // #0B1136
  doc.rect(0, 0, pageWidth, 30, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('DDL ALAS DE ÁGUILA AD · REPORTE GENERAL DE LA OBRA', margin, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `Período: ${monthLabel} (${report.monthClosed ? 'Mes Cerrado' : 'Mes Abierto'})  |  Filial / Iglesia: ${report.branch}`,
    margin,
    19
  );
  doc.text(
    `Autoridad: ${report.pastorName} (${formatLeadershipLevelLabel(report.pastorLevel)})  |  Emitido: ${generatedDate}`,
    margin,
    25
  );

  let cursorY = 38;

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > pageHeight - 18) {
      doc.addPage();
      cursorY = 16;
    }
  };

  const addSectionTitle = (title: string) => {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(11, 17, 54);
    doc.text(title, margin, cursorY);
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, cursorY + 2, pageWidth - margin, cursorY + 2);
    cursorY += 7;
  };

  // Section 1: Structure & Levels
  addSectionTitle('1. Resumen de Estructura y Escalafón de Liderazgo');

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [11, 17, 54], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [15, 23, 42] },
    head: [
      [
        'Miembros Totales',
        'Activos',
        'En Seguimiento',
        'Inactivos',
        'Frontales Directos',
        'Líneas Discipulares',
      ],
    ],
    body: [
      [
        String(report.structureSummary.totalMembers),
        String(report.structureSummary.activeMembers),
        String(report.structureSummary.trackingMembers),
        String(report.structureSummary.inactiveMembers),
        String(report.structureSummary.frontlineCount),
        String(report.structureSummary.totalLines),
      ],
    ],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY) + 5;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [15, 23, 42] },
    head: [['Nivel de Liderazgo', 'Cantidad en Estructura']],
    body: report.structureSummary.levelCounts.map((lc) => [
      formatLeadershipLevelLabel(lc.level),
      String(lc.count),
    ]),
    columnStyles: {
      1: { halign: 'right' },
    },
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY) + 9;

  // Section 2: Educational Pillars & Evidences
  addSectionTitle('2. Progreso Consolidado de Pilares y Evidencias del Mes');

  const memberBasis = Math.max(1, report.structureSummary.totalMembers);
  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [11, 17, 54], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [15, 23, 42] },
    head: [['Pilar / Indicador Mensual', 'Total Acumulado', 'Meta Referencial de Red']],
    body: [
      [
        '01. Audio Diario (20% calificación)',
        `${report.pillarsSummary.totalAudios} audios`,
        `${memberBasis * MONTHLY_TARGETS.AUDIOS} (${MONTHLY_TARGETS.AUDIOS}/persona)`,
      ],
      [
        '02. Devocionales Virtuales (20% · 3/sem)',
        `${report.pillarsSummary.totalDevocionales} asistencias`,
        `${memberBasis * MONTHLY_TARGETS.DEVOCIONALES} (${MONTHLY_TARGETS.DEVOCIONALES}/persona)`,
      ],
      [
        '03. Resúmenes de Lectura (20% · 1/sem)',
        `${report.pillarsSummary.totalResumenes} resúmenes`,
        `${memberBasis * MONTHLY_TARGETS.RESUMENES} (${MONTHLY_TARGETS.RESUMENES}/persona)`,
      ],
      [
        '04. Reunión Social Semanal (20% · 1/sem)',
        `${report.pillarsSummary.totalSociales} asistencias`,
        `${memberBasis * MONTHLY_TARGETS.REUNIONES_SOCIALES} (${MONTHLY_TARGETS.REUNIONES_SOCIALES}/persona)`,
      ],
      [
        '05. Evidencias Fotográficas (10% calificación)',
        `${report.pillarsSummary.totalEvidencias} fotos`,
        `${MONTHLY_TARGETS.EVIDENCIAS} fotos/persona`,
      ],
      [
        '06. Diezmo (10% · >= 1 vez/mes)',
        `${report.pillarsSummary.totalDiezmos ?? 0} personas`,
        `${memberBasis} (>= 1 vez/mes por persona)`,
      ],
      [
        'Promedio Mensual de Calificación',
        `${report.pillarsSummary.avgQualificationPoints} / ${MONTHLY_TARGETS.MAX_POINTS} pts`,
        `Cumplimiento semanal prom.: ${report.pillarsSummary.avgWeeklyCompliancePct}%`,
      ],
    ],
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY) + 9;

  // Section 3: Discipleship Lines
  addSectionTitle('3. Rendimiento por Línea Discipular');
  if (report.linesBreakdown.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text('No hay líneas discipulares registradas en este período.', margin, cursorY);
    cursorY += 8;
  } else {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [11, 17, 54], textColor: 255, fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5, textColor: [15, 23, 42] },
      head: [
        [
          'Línea Discipular',
          'Miembros',
          'Audios',
          'Devoc.',
          'Lect.',
          'Social',
          'Fotos',
          'Diezmo',
          'Prom. Pts',
          'Ofrendas',
        ],
      ],
      body: report.linesBreakdown.map((l) => [
        l.lineName,
        `${l.totalMembers} (${l.activeMembers} act.)`,
        String(l.audios),
        String(l.devocionales),
        String(l.resumenes),
        String(l.sociales),
        String(l.evidencias),
        `${l.diezmos ?? 0}/${l.totalMembers}`,
        `${l.avgPoints} pts`,
        formatCurrency(l.offeringsTotal),
      ]),
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right' },
        8: { halign: 'right' },
        9: { halign: 'right' },
      },
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY) + 9;
  }

  // Section 4: General Fund DDL Summary
  addSectionTitle('4. Fondo General DDL y Distribución Porcentual');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Total recaudado en ${monthLabel}: ${formatCurrency(report.fundSummary.totalOfferings)} (${report.fundSummary.offeringsCount} registros)`,
    margin,
    cursorY
  );
  cursorY += 4;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: 'striped',
    headStyles: { fillColor: [11, 17, 54], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [15, 23, 42] },
    head: [['Rubro de Distribución', '% Asignado', 'Monto Correspondiente']],
    body: report.fundSummary.buckets.map((b) => [
      b.label,
      `${b.pct}%`,
      formatCurrency(b.amount),
    ]),
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
    },
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY) + 9;

  // Section 5: Complete Member Details
  addSectionTitle('5. Detalle Completo de Estructura, Pilares y Nivel por Miembro');
  if (report.memberDetails.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text('No se registraron miembros en la estructura durante este mes.', margin, cursorY);
    cursorY += 8;
  } else {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [11, 17, 54], textColor: 255, fontSize: 7 },
      bodyStyles: { fontSize: 7, textColor: [15, 23, 42] },
      head: [
        [
          'Nombre',
          'Línea',
          'Discipulador',
          'Estado',
          'Nivel (Ant. -> Cierre)',
          'Aud/Dev/Lec/Soc/Fot/Diezmo',
          'Pts',
          'Ofrenda',
        ],
      ],
      body: report.memberDetails.map((m) => [
        m.fullName,
        m.lineName,
        m.sponsorName,
        m.status,
        m.previousLevel === m.finalLevel
          ? formatLeadershipLevelLabel(m.finalLevel)
          : `${formatLeadershipLevelLabel(m.previousLevel)} -> ${formatLeadershipLevelLabel(m.finalLevel)}`,
        `${m.audios}/${m.devocionales}/${m.resumenes}/${m.sociales}/${m.evidencias}/${(m.diezmos ?? 0) >= 1 ? 'Sí' : 'No'}`,
        `${m.totalPoints}`,
        formatCurrency(m.monthlyOfferingAmount),
      ]),
      columnStyles: {
        5: { halign: 'center' },
        6: { halign: 'right' },
        7: { halign: 'right' },
      },
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY) + 9;
  }

  // Section 6: Evidence Summary
  addSectionTitle('6. Evidencias Fotográficas Registradas en el Mes');
  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [15, 23, 42] },
    head: [['Categoría de Evidencia', 'Cantidad de Registros']],
    body: report.evidenceSummary.byCategory.map((c) => [c.category, String(c.count)]),
    columnStyles: {
      1: { halign: 'right' },
    },
  });
  cursorY = (doc.lastAutoTable?.finalY ?? cursorY) + 5;

  if (report.evidenceSummary.items.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [11, 17, 54], textColor: 255, fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5, textColor: [15, 23, 42] },
      head: [['Fecha', 'Título', 'Categoría', 'Línea', 'Miembro']],
      body: report.evidenceSummary.items.map((ev) => [
        ev.eventDate,
        ev.title,
        ev.category,
        ev.lineName,
        ev.memberName,
      ]),
    });
  }

  // Page Footers
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 13, margin + contentWidth, pageHeight - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `DDL Alas de Águila AD · Reporte General de la Obra (${monthLabel})`,
      margin,
      pageHeight - 8
    );
    doc.text(`Página ${i} de ${totalPages}`, pageWidth - margin, pageHeight - 8, {
      align: 'right',
    });
  }

  doc.save(`Reporte-de-la-Obra-DDL-${report.monthKey}.pdf`);
}

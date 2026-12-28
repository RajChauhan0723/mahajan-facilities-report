import { jsPDF } from 'jspdf';
import { MAHAJAN_LOGO_BASE64 } from './logoBase64.js';
import { getSiteById, DEFAULT_SITE_ID } from './sites.js';

// Color Palette Constants: Royal Navy Blue, Regal Metallic Gold, Crisp White
const NAVY_PRIMARY = [12, 35, 64];      // #0c2340 - Royal Corporate Navy Blue
const NAVY_LIGHT = [232, 240, 248];     // #e8f0f8 - Soft Navy Tint
const GOLD_PRIMARY = [197, 155, 39];    // #c59b27 - Regal Metallic Gold
const GOLD_LIGHT = [251, 245, 226];     // #fbf5e2 - Soft Gold Tint
const GOLD_DARK = [163, 122, 21];       // #a37a15 - Deep Gold Accent
const TEXT_DARK = [30, 41, 59];         // #1e293b - Slate Dark Text
const TEXT_MUTED = [100, 116, 139];     // #64748b - Slate Muted Text
const BORDER_COLOR = [226, 232, 240];   // #e2e8f0 - Light Grey Divider
const BG_LIGHT = [248, 250, 252];       // #f8fafc - Card Background
const WHITE = [255, 255, 255];
const ACCENT_BLUE = [29, 78, 216];      // #1d4ed8 - Royal Blue for General Cleaning

/**
 * Format date object or string into DD-MM-YYYY
 */
export function formatDisplayDate(dateInput) {
  if (!dateInput) return '';
  if (/^\d{2}-\d{2}-\d{4}$/.test(dateInput)) {
    return dateInput;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const [y, m, d] = dateInput.split('-');
    return `${d}-${m}-${y}`;
  }
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return String(dateInput);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

/**
 * Generates the complete A4 PDF Inspection Report for either split-section or single-section sites
 */
export async function generateDailyReportPDF({ site, reportDate, floors, onProgress }) {
  const activeSite = site || getSiteById(DEFAULT_SITE_ID);
  const isSingleMode = activeSite.mode === 'single';
  const formattedDate = formatDisplayDate(reportDate);
  const fileName = `Mahajan_Facilities_${activeSite.slug}_Daily_Cleaning_Report_${formattedDate}.pdf`;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const pageWidth = 210;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 182mm
  const maxY = 272; // Safe space for footer at 286mm

  // Compute overall statistics
  let totalGeneralPhotos = 0;
  let totalWashroomPhotos = 0;
  let grandTotalPhotos = 0;
  let floorsDocumented = 0;

  const floorStats = floors.map((f) => {
    if (isSingleMode) {
      const total = Array.isArray(f.photos) ? f.photos.length : 0;
      grandTotalPhotos += total;
      if (total > 0) floorsDocumented++;
      return { id: f.id, name: f.name, genCount: 0, washCount: 0, total };
    }
    const genCount = f.generalPhotos ? f.generalPhotos.length : 0;
    const washCount = f.washroomPhotos ? f.washroomPhotos.length : 0;
    const total = genCount + washCount;
    totalGeneralPhotos += genCount;
    totalWashroomPhotos += washCount;
    grandTotalPhotos += total;
    if (total > 0) floorsDocumented++;
    return { id: f.id, name: f.name, genCount, washCount, total };
  });

  const firstFloorName = floors[0]?.name || 'Ground Floor';
  const lastFloorName = floors[floors.length - 1]?.name || '';
  const floorRangeLabel = activeSite.coverageLabel || `${firstFloorName} to ${lastFloorName} (${floors.length} Levels)`;
  const unitLabel = activeSite.unitLabel || 'Floor';
  const unitLabelPlural = activeSite.unitLabelPlural || 'Floors';

  if (onProgress) onProgress({ step: 'cover', message: 'Creating Executive Cover Page...' });

  // ==========================================
  // PAGE 1: COVER PAGE
  // ==========================================
  drawCoverPage(doc, {
    site: activeSite,
    isSingleMode,
    unitLabel,
    unitLabelPlural,
    formattedDate,
    floorRangeLabel,
    floorStats,
    floorsDocumented,
    totalGeneralPhotos,
    totalWashroomPhotos,
    grandTotalPhotos,
    pageWidth,
    contentWidth,
    marginX
  });

  // ==========================================
  // FOLLOWING PAGES: FLOOR-WISE PHOTO REPORT
  // ==========================================
  const totalFloors = floors.length;

  for (let floorIndex = 0; floorIndex < totalFloors; floorIndex++) {
    const floor = floors[floorIndex];
    if (onProgress) {
      onProgress({
        step: 'floor',
        current: floorIndex + 1,
        total: totalFloors,
        message: `Rendering ${floor.name} (${floorIndex + 1}/${totalFloors})...`
      });
    }

    doc.addPage();
    let currentY = 16;

    currentY = drawFloorHeader(doc, activeSite.name, floor.name, floor.group, marginX, currentY, contentWidth);

    if (isSingleMode) {
      currentY = await renderFloorSection(doc, {
        floorName: floor.name,
        badgeLabel: 'PHOTOS',
        sectionHeading: 'Cleaning Photos',
        emptyMessage: `No photos uploaded for this ${unitLabel.toLowerCase()}.`,
        badgeColor: ACCENT_BLUE,
        photos: floor.photos || [],
        currentY,
        marginX,
        contentWidth,
        maxY
      });
    } else {
      currentY = await renderFloorSection(doc, {
        floorName: floor.name,
        badgeLabel: 'SEC A',
        sectionHeading: 'Section A — General Cleaning Photos',
        badgeColor: ACCENT_BLUE,
        photos: floor.generalPhotos || [],
        currentY,
        marginX,
        contentWidth,
        maxY
      });

      currentY += 4;
      if (currentY + 28 > maxY) {
        doc.addPage();
        currentY = 16;
        currentY = drawContinuationHeader(doc, floor.name, 'Section B — Washroom Cleaning Photos', marginX, currentY, contentWidth);
      }

      currentY = await renderFloorSection(doc, {
        floorName: floor.name,
        badgeLabel: 'SEC B',
        sectionHeading: 'Section B — Washroom Cleaning Photos',
        badgeColor: GOLD_PRIMARY,
        photos: floor.washroomPhotos || [],
        currentY,
        marginX,
        contentWidth,
        maxY
      });
    }
  }

  // ==========================================
  // PAGE FOOTERS AND NUMBERING ACROSS ALL PAGES
  // ==========================================
  if (onProgress) onProgress({ step: 'finalize', message: 'Finalizing page numbers & stamps...' });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageFooter(doc, {
      siteName: activeSite.name,
      pageNumber: p,
      totalPages,
      formattedDate,
      pageWidth,
      marginX
    });
  }

  const pdfBlob = doc.output('blob');
  const pdfUrl = URL.createObjectURL(pdfBlob);

  return {
    doc,
    blob: pdfBlob,
    url: pdfUrl,
    fileName,
    totalPages
  };
}

/**
 * Draws the First Page (Executive Cover Page)
 */
function drawCoverPage(
  doc,
  {
    site,
    isSingleMode,
    unitLabel,
    unitLabelPlural,
    formattedDate,
    floorRangeLabel,
    floorStats,
    floorsDocumented,
    totalGeneralPhotos,
    totalWashroomPhotos,
    grandTotalPhotos,
    pageWidth,
    contentWidth,
    marginX
  }
) {
  // Top Corporate Navy Accent Bar with Regal Gold Strip
  doc.setFillColor(...NAVY_PRIMARY);
  doc.rect(0, 0, pageWidth, 6, 'F');
  doc.setFillColor(...GOLD_PRIMARY);
  doc.rect(0, 6, pageWidth, 2.5, 'F');

  let y = 19;

  // Official Company Logo & Brand Header
  try {
    doc.addImage(MAHAJAN_LOGO_BASE64, 'PNG', marginX, y, 20, 20);
  } catch (err) {
    console.warn('Could not add logo to PDF:', err);
  }

  doc.setTextColor(...NAVY_PRIMARY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('MAHAJAN FACILITIES', marginX + 24, y + 7.5);

  doc.setTextColor(...GOLD_DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('SMART FACILITY SOLUTIONS & INTEGRATED SERVICES', marginX + 24, y + 12.5);

  // Site badge on right side of brand header
  doc.setFillColor(...GOLD_LIGHT);
  doc.setDrawColor(...GOLD_PRIMARY);
  doc.setLineWidth(0.4);
  const siteTag = `SITE: ${site.name.toUpperCase()}`;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  const tagWidth = Math.min(doc.getTextWidth(siteTag) + 10, 92);
  doc.roundedRect(marginX + contentWidth - tagWidth, y + 3, tagWidth, 10, 1.5, 1.5, 'FD');
  doc.setTextColor(...NAVY_PRIMARY);
  doc.text(siteTag, marginX + contentWidth - tagWidth / 2, y + 9.2, { align: 'center' });

  y += 25;

  // Main Document Title
  doc.setTextColor(...NAVY_PRIMARY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19.5);
  doc.text('DAILY HOUSEKEEPING CLEANING REPORT', marginX, y);

  y += 6.5;
  doc.setTextColor(...TEXT_MUTED);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`${site.name} — Daily Quality & Hygiene Inspection Documentation`, marginX, y);

  y += 5.5;
  doc.setDrawColor(...GOLD_PRIMARY);
  doc.setLineWidth(0.6);
  doc.line(marginX, y, marginX + contentWidth, y);

  y += 8;

  // Summary Information Cards Grid
  const kpis = isSingleMode
    ? [
        { label: 'REPORT DATE', val: formattedDate, color: NAVY_PRIMARY },
        { label: `${unitLabelPlural.toUpperCase()} DOCUMENTED`, val: `${floorsDocumented} / ${floorStats.length}`, color: ACCENT_BLUE },
        { label: 'TOTAL PHOTOS', val: String(grandTotalPhotos), color: GOLD_DARK }
      ]
    : [
        { label: 'REPORT DATE', val: formattedDate, color: NAVY_PRIMARY },
        { label: 'GENERAL PHOTOS', val: String(totalGeneralPhotos), color: ACCENT_BLUE },
        { label: 'WASHROOM PHOTOS', val: String(totalWashroomPhotos), color: GOLD_PRIMARY },
        { label: 'TOTAL PHOTOS', val: String(grandTotalPhotos), color: NAVY_PRIMARY }
      ];

  const cardGap = 3;
  const cardW = (contentWidth - cardGap * (kpis.length - 1)) / kpis.length;
  const cardH = 22;

  kpis.forEach((kpi, idx) => {
    const cx = marginX + idx * (cardW + cardGap);
    doc.setFillColor(...BG_LIGHT);
    doc.setDrawColor(...BORDER_COLOR);
    doc.roundedRect(cx, y, cardW, cardH, 2, 2, 'FD');

    doc.setFillColor(...kpi.color);
    doc.rect(cx, y, cardW, 2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(kpi.label, cx + 3.5, y + 8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(...kpi.color);
    doc.text(kpi.val, cx + 3.5, y + 16.5);
  });

  y += cardH + 9;

  // Building Coverage Header with Gold Trim
  doc.setFillColor(...NAVY_PRIMARY);
  doc.roundedRect(marginX, y, contentWidth, 8, 1, 1, 'F');
  doc.setFillColor(...GOLD_PRIMARY);
  doc.rect(marginX, y + 7.2, contentWidth, 0.8, 'F');
  doc.setTextColor(...WHITE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.text(`COVERAGE: ${floorRangeLabel}`, marginX + 4, y + 5.5);

  y += 12;

  // Executive Breakdown Table
  doc.setTextColor(...NAVY_PRIMARY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`${unitLabel}-Wise Inspection Breakdown`, marginX, y);

  y += 4;

  // Table Header
  doc.setFillColor(...NAVY_PRIMARY);
  doc.rect(marginX, y, contentWidth, 7, 'F');
  doc.setFillColor(...GOLD_PRIMARY);
  doc.rect(marginX, y + 6.3, contentWidth, 0.7, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...WHITE);

  const colX = [marginX, marginX + 55, marginX + 98, marginX + 140];
  const singleTotalX = marginX + 130;

  if (isSingleMode) {
    doc.text(unitLabel === 'Area' ? 'Area / Section' : 'Floor Level', colX[0] + 3, y + 4.8);
    doc.text('Uploaded Photos', singleTotalX + 3, y + 4.8);
  } else {
    doc.text('Floor Level', colX[0] + 3, y + 4.8);
    doc.text('General Cleaning', colX[1] + 3, y + 4.8);
    doc.text('Washroom Cleaning', colX[2] + 3, y + 4.8);
    doc.text('Total Photos', colX[3] + 3, y + 4.8);
  }

  y += 7;

  // Table Rows (compact enough so 13 floors fit cleanly on Page 1 with notice box)
  const rowH = floorStats.length > 12 ? 5.9 : 6.2;

  floorStats.forEach((fs, i) => {
    if (i % 2 === 1) {
      doc.setFillColor(252, 253, 254);
      doc.rect(marginX, y, contentWidth, rowH, 'F');
    }
    doc.setDrawColor(...BORDER_COLOR);
    doc.line(marginX, y + rowH, marginX + contentWidth, y + rowH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...TEXT_DARK);
    doc.text(fs.name, colX[0] + 3, y + 4.2);

    if (isSingleMode) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...(fs.total > 0 ? NAVY_PRIMARY : TEXT_MUTED));
      doc.text(`${fs.total} photo${fs.total === 1 ? '' : 's'}`, singleTotalX + 3, y + 4.2);
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...TEXT_DARK);
      doc.text(`${fs.genCount} photos`, colX[1] + 3, y + 4.2);
      doc.text(`${fs.washCount} photos`, colX[2] + 3, y + 4.2);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...(fs.total > 0 ? NAVY_PRIMARY : TEXT_MUTED));
      doc.text(`${fs.total} photos`, colX[3] + 3, y + 4.2);
    }

    y += rowH;
  });

  // Table Grand Total Row
  const totalRowH = 7.5;
  doc.setFillColor(...GOLD_LIGHT);
  doc.rect(marginX, y, contentWidth, totalRowH, 'F');
  doc.setDrawColor(...GOLD_PRIMARY);
  doc.setLineWidth(0.5);
  doc.rect(marginX, y, contentWidth, totalRowH, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY_PRIMARY);
  doc.text(`Grand Total (${floorStats.length} ${unitLabelPlural})`, colX[0] + 3, y + 5.2);

  if (isSingleMode) {
    doc.setTextColor(...GOLD_DARK);
    doc.text(`${grandTotalPhotos} photo${grandTotalPhotos === 1 ? '' : 's'}`, singleTotalX + 3, y + 5.2);
  } else {
    doc.text(`${totalGeneralPhotos} photos`, colX[1] + 3, y + 5.2);
    doc.text(`${totalWashroomPhotos} photos`, colX[2] + 3, y + 5.2);
    doc.setTextColor(...GOLD_DARK);
    doc.text(`${grandTotalPhotos} photos`, colX[3] + 3, y + 5.2);
  }

  y += totalRowH + 9;

  // Corporate Verification Notice Box
  doc.setFillColor(...BG_LIGHT);
  doc.setDrawColor(...BORDER_COLOR);
  doc.roundedRect(marginX, y, contentWidth, 16, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...NAVY_PRIMARY);
  doc.text('INSPECTION VERIFICATION NOTICE', marginX + 4, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(
    `This daily inspection report for ${site.name} has been compiled directly from site photographic records.`,
    marginX + 4,
    y + 9.8
  );
  doc.text(
    'All photo attachments are floor-indexed in ascending sequence for facility audit compliance.',
    marginX + 4,
    y + 13.5
  );
}

/**
 * Draws the Main Floor Banner
 */
function drawFloorHeader(doc, siteName, floorName, groupName, marginX, currentY, contentWidth) {
  doc.setFillColor(...NAVY_PRIMARY);
  doc.roundedRect(marginX, currentY, contentWidth, 10, 1.5, 1.5, 'F');
  doc.setFillColor(...GOLD_PRIMARY);
  doc.rect(marginX, currentY + 8.5, contentWidth, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(...WHITE);
  doc.text(floorName.toUpperCase(), marginX + 5, currentY + 6.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...GOLD_LIGHT);
  const rightText = groupName ? `${siteName} • ${groupName}` : siteName;
  doc.text(rightText, marginX + contentWidth - 5, currentY + 6.3, { align: 'right' });

  return currentY + 14;
}

/**
 * Draws a Floor/Section continuation header when content rolls over to a new page
 */
function drawContinuationHeader(doc, floorName, sectionName, marginX, currentY, contentWidth) {
  doc.setFillColor(...NAVY_LIGHT);
  doc.setDrawColor(...BORDER_COLOR);
  doc.roundedRect(marginX, currentY, contentWidth, 8, 1, 1, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY_PRIMARY);
  doc.text(`${floorName.toUpperCase()} (Continued) — ${sectionName}`, marginX + 4, currentY + 5.5);

  return currentY + 12;
}

/**
 * Renders a specific floor section (split Section A/B or single Cleaning Photos section)
 */
async function renderFloorSection(doc, { floorName, badgeLabel, sectionHeading, badgeColor, photos, emptyMessage, currentY, marginX, contentWidth, maxY }) {
  if (currentY + 22 > maxY) {
    doc.addPage();
    currentY = 16;
    currentY = drawContinuationHeader(doc, floorName, sectionHeading, marginX, currentY, contentWidth);
  }

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(...BORDER_COLOR);
  doc.roundedRect(marginX, currentY, contentWidth, 7.5, 1, 1, 'FD');

  doc.setFillColor(...badgeColor);
  doc.roundedRect(marginX + 2, currentY + 1.5, 17, 4.5, 1, 1, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...WHITE);
  doc.text(badgeLabel, marginX + 10.5, currentY + 4.7, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...NAVY_PRIMARY);
  doc.text(sectionHeading, marginX + 22, currentY + 5.2);

  const countBadge = `${photos.length} Photo${photos.length === 1 ? '' : 's'}`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(countBadge, marginX + contentWidth - 4, currentY + 5.2, { align: 'right' });

  currentY += 10.5;

  if (!photos || photos.length === 0) {
    doc.setFillColor(...BG_LIGHT);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, currentY, contentWidth, 12, 1, 1, 'FD');

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(emptyMessage || 'No photos uploaded for this section.', marginX + 5, currentY + 7.5);

    return currentY + 16;
  }

  const colGap = 8;
  const photoCardW = (contentWidth - colGap) / 2;
  const photoCardH = 65;
  const innerMaxW = photoCardW - 4;
  const innerMaxH = photoCardH - 11;
  const rowHeight = photoCardH + 5;

  for (let i = 0; i < photos.length; i += 2) {
    if (currentY + rowHeight > maxY) {
      doc.addPage();
      currentY = 16;
      currentY = drawContinuationHeader(doc, floorName, sectionHeading, marginX, currentY, contentWidth);
    }

    const rowPhotos = [photos[i], photos[i + 1]].filter(Boolean);

    for (let c = 0; c < rowPhotos.length; c++) {
      const photo = rowPhotos[c];
      const photoIndex = i + c + 1;
      const cardX = marginX + c * (photoCardW + colGap);
      const cardY = currentY;

      doc.setFillColor(...WHITE);
      doc.setDrawColor(...BORDER_COLOR);
      doc.setLineWidth(0.35);
      doc.roundedRect(cardX, cardY, photoCardW, photoCardH, 1.5, 1.5, 'FD');

      const aspect = photo.aspectRatio || (photo.width && photo.height ? photo.width / photo.height : 1.33);
      const boxAspect = innerMaxW / innerMaxH;

      let renderW, renderH;
      if (aspect >= boxAspect) {
        renderW = innerMaxW;
        renderH = innerMaxW / aspect;
      } else {
        renderH = innerMaxH;
        renderW = innerMaxH * aspect;
      }

      const imgX = cardX + 2 + (innerMaxW - renderW) / 2;
      const imgY = cardY + 2 + (innerMaxH - renderH) / 2;

      doc.setFillColor(248, 250, 252);
      doc.rect(cardX + 2, cardY + 2, innerMaxW, innerMaxH, 'F');

      try {
        doc.addImage(photo.dataUrl, 'JPEG', imgX, imgY, renderW, renderH, undefined, 'FAST');
      } catch (imgErr) {
        console.error('Failed to embed image into PDF:', imgErr);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...TEXT_MUTED);
        doc.text('[Image Render Error]', cardX + 15, cardY + 25);
      }

      const captionY = cardY + photoCardH - 7;
      doc.setFillColor(245, 247, 250);
      doc.rect(cardX, captionY, photoCardW, 7, 'F');
      doc.setDrawColor(...BORDER_COLOR);
      doc.line(cardX, captionY, cardX + photoCardW, captionY);

      const photoNumText = `Photo ${String(photoIndex).padStart(2, '0')}`;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...NAVY_PRIMARY);
      doc.text(photoNumText, cardX + 3.5, captionY + 4.8);

      const truncatedName = photo.name ? (photo.name.length > 22 ? photo.name.substring(0, 20) + '...' : photo.name) : '';
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(...TEXT_MUTED);
      doc.text(truncatedName, cardX + photoCardW - doc.getTextWidth(truncatedName) - 3.5, captionY + 4.8);
    }

    currentY += rowHeight;
  }

  return currentY;
}

/**
 * Draws the Professional Footer on Every Page
 */
function drawPageFooter(doc, { siteName, pageNumber, totalPages, formattedDate, pageWidth, marginX }) {
  const footerY = 286;

  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.4);
  doc.line(marginX, footerY, pageWidth - marginX, footerY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...NAVY_PRIMARY);
  doc.text('Mahajan Facilities', marginX, footerY + 5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...TEXT_MUTED);
  doc.text(` | ${siteName}`, marginX + doc.getTextWidth('Mahajan Facilities'), footerY + 5);

  const centerText = `Report Date: ${formattedDate}`;
  const centerWidth = doc.getTextWidth(centerText);
  doc.text(centerText, (pageWidth - centerWidth) / 2, footerY + 5);

  const pageText = `Page ${pageNumber} of ${totalPages}`;
  const pageTextWidth = doc.getTextWidth(pageText);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...NAVY_PRIMARY);
  doc.text(pageText, pageWidth - marginX - pageTextWidth, footerY + 5);
}

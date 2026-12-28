const PDFDocument = require('pdfkit');
const config = require('../config/env');

const formatMoney = (amount = 0) => {
  return `INR ${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatDateTime = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

/**
 * Generates an executive, luxury A4 PDF receipt buffer for a given payment record.
 * @param {Object} payment Populated payment object
 * @returns {Promise<Buffer>}
 */
function generateReceiptPdfBuffer(payment) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 0,
        info: {
          Title: `Receipt-${payment.transactionId || payment._id}`,
          Author: config.gym?.name || 'Vino Fitness Studio',
          Subject: 'Official Payment Receipt',
        },
      });

      const buffers = [];
      doc.on('data', (chunk) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', (err) => reject(err));

      const member = payment.member || {};
      const membership = payment.membership || {};
      const plan = membership.membershipPlan || {};
      const gym = config.gym || {};

      const isRefunded = payment.paymentStatus === 'refunded';
      const isPending = payment.paymentStatus === 'pending';
      const totalAmount = Number(membership.totalAmount ?? payment.amount ?? 0);
      const admissionFee = Number(membership.admissionFee || 0);
      const amountPaidTotal = Number(membership.amountPaid ?? payment.amount ?? 0);
      const pendingAmount =
        membership.pendingAmount !== undefined && membership.pendingAmount !== null
          ? Number(membership.pendingAmount)
          : Math.max(0, totalAmount - amountPaidTotal);
      const isPartial = !isRefunded && !isPending && pendingAmount > 0;

      // Palette — Obsidian & Electric Lime Luxury Theme (print-friendly on crisp white A4)
      const obsidian = '#0B0F17';
      const slateDark = '#1E293B';
      const slateMuted = '#64748B';
      const surface = '#F8FAFC';
      const border = '#E2E8F0';
      const lime = '#C6FF00';
      const emerald = '#15803D';
      const emeraldBg = '#DCFCE7';
      const amber = '#B45309';
      const amberBg = '#FEF3C7';
      const crimson = '#B91C1C';
      const crimsonBg = '#FEE2E2';

      const pageW = 595.28;
      const margin = 42;
      const contentW = pageW - margin * 2;

      // --- TOP LIME ACCENT BAR & DARK HEADER ---
      doc.rect(0, 0, pageW, 6).fill(lime);
      doc.rect(0, 6, pageW, 104).fill(obsidian);

      // Brand Name & Studio Tagline
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(20)
        .text('VINO ', margin, 30, { continued: true })
        .fillColor(lime).text('FITNESS STUDIO');
      doc.fillColor('#94A3B8').font('Helvetica').fontSize(8.5)
        .text('UNISEX FITNESS STUDIO  •  STRENGTH  •  CONDITIONING  •  COACHING', margin, 56, {
          characterSpacing: 0.8,
        });
      doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8.5)
        .text(`${gym.address || 'MG Road, Bengaluru'}  |  ${gym.phone || '+91 96884 26590'}`, margin, 74);

      // Right Receipt Title & ID
      doc.fillColor(lime).font('Helvetica-Bold').fontSize(9)
        .text('OFFICIAL RECEIPT', pageW - margin - 180, 28, { width: 180, align: 'right', characterSpacing: 1.2 });
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13)
        .text(`#${String(payment.transactionId || payment._id).slice(-12).toUpperCase()}`, pageW - margin - 180, 44, {
          width: 180,
          align: 'right',
        });
      doc.fillColor('#94A3B8').font('Helvetica').fontSize(8.5)
        .text(`Issued: ${formatDate(payment.paymentDate || payment.createdAt)}`, pageW - margin - 180, 64, {
          width: 180,
          align: 'right',
        });

      // --- HERO STATUS & AMOUNT STRIP ---
      const heroY = 130;
      doc.roundedRect(margin, heroY, contentW, 66, 8).fillAndStroke(surface, border);

      const badgeColor = isRefunded ? crimson : isPending ? amber : isPartial ? amber : emerald;
      const badgeBg = isRefunded ? crimsonBg : isPending ? amberBg : isPartial ? amberBg : emeraldBg;
      const badgeLabel = isRefunded
        ? 'REFUNDED'
        : isPending
          ? 'PAYMENT PENDING'
          : isPartial
            ? 'PARTIAL INSTALMENT PAID'
            : 'PAID IN FULL';

      doc.fillColor(slateMuted).font('Helvetica-Bold').fontSize(8)
        .text('PAYMENT STATUS', margin + 18, heroY + 14, { characterSpacing: 0.8 });
      doc.roundedRect(margin + 18, heroY + 28, 152, 22, 11).fill(badgeBg);
      doc.fillColor(badgeColor).font('Helvetica-Bold').fontSize(8.5)
        .text(badgeLabel, margin + 18, heroY + 34, { width: 152, align: 'center' });

      doc.fillColor(slateMuted).font('Helvetica-Bold').fontSize(8)
        .text('AMOUNT RECEIVED', pageW - margin - 218, heroY + 14, { width: 200, align: 'right', characterSpacing: 0.8 });
      doc.fillColor(obsidian).font('Helvetica-Bold').fontSize(22)
        .text(formatMoney(payment.amount), pageW - margin - 218, heroY + 28, { width: 200, align: 'right' });

      // --- MEMBER & STUDIO CARDS ---
      const cardsY = 212;
      const cardGap = 14;
      const cardW = (contentW - cardGap) / 2;
      const cardH = 104;

      // Received From Card
      doc.roundedRect(margin, cardsY, cardW, cardH, 8).fillAndStroke('#FFFFFF', border);
      doc.fillColor(slateMuted).font('Helvetica-Bold').fontSize(8)
        .text('BILLED TO (MEMBER)', margin + 16, cardsY + 14, { characterSpacing: 0.8 });
      doc.fillColor(obsidian).font('Helvetica-Bold').fontSize(12)
        .text(member.fullName || 'Member', margin + 16, cardsY + 30, { width: cardW - 32, ellipsis: true });
      doc.fillColor(slateDark).font('Helvetica').fontSize(9)
        .text(`Member ID: ${member.memberId || '—'}`, margin + 16, cardsY + 48)
        .text(`Phone: ${member.mobileNumber || '—'}`, margin + 16, cardsY + 62)
        .text(`Address: ${member.address || '—'}`, margin + 16, cardsY + 76, { width: cardW - 32, height: 22, ellipsis: true });

      // Issued By Card
      const rightCardX = margin + cardW + cardGap;
      doc.roundedRect(rightCardX, cardsY, cardW, cardH, 8).fillAndStroke('#FFFFFF', border);
      doc.fillColor(slateMuted).font('Helvetica-Bold').fontSize(8)
        .text('ISSUED BY', rightCardX + 16, cardsY + 14, { characterSpacing: 0.8 });
      doc.fillColor(obsidian).font('Helvetica-Bold').fontSize(12)
        .text(gym.name || 'Vino Fitness Studio', rightCardX + 16, cardsY + 30, { width: cardW - 32, ellipsis: true });
      doc.fillColor(slateDark).font('Helvetica').fontSize(9)
        .text(`Address: ${gym.address || 'MG Road, Bengaluru'}`, rightCardX + 16, cardsY + 48, { width: cardW - 32, ellipsis: true })
        .text(`Phone: ${gym.phone || '+91 96884 26590'}`, rightCardX + 16, cardsY + 62)
        .text(`Email: ${gym.email || 'contact@vinofitness.com'}`, rightCardX + 16, cardsY + 76, { width: cardW - 32, ellipsis: true });

      // --- TRANSACTION METADATA BAR ---
      const metaY = 332;
      doc.roundedRect(margin, metaY, contentW, 48, 8).fillAndStroke(surface, border);

      const metaCols = [
        { label: 'PAYMENT DATE & TIME', value: formatDateTime(payment.paymentDate || payment.createdAt) },
        {
          label: 'PAYMENT MODE',
          value:
            payment.paymentMethod === 'cash'
              ? 'Cash Counter'
              : payment.paymentMethod === 'upi'
                ? 'UPI'
                : payment.paymentMethod === 'card'
                  ? 'Card'
                  : (payment.paymentMethod || 'Cash').toUpperCase(),
        },
        { label: 'PAYMENT TYPE', value: (payment.action || 'new_membership').replace(/_/g, ' ').toUpperCase() },
        { label: 'MEMBERSHIP STATUS', value: (membership.status || 'active').toUpperCase() },
      ];
      const metaColW = contentW / metaCols.length;
      metaCols.forEach((col, i) => {
        const x = margin + i * metaColW;
        if (i > 0) {
          doc.strokeColor(border).lineWidth(1).moveTo(x, metaY + 10).lineTo(x, metaY + 38).stroke();
        }
        doc.fillColor(slateMuted).font('Helvetica-Bold').fontSize(7.5)
          .text(col.label, x + 12, metaY + 11, { width: metaColW - 20 });
        doc.fillColor(obsidian).font('Helvetica-Bold').fontSize(9)
          .text(col.value, x + 12, metaY + 24, { width: metaColW - 20, ellipsis: true });
      });

      // --- LINE ITEMS TABLE ---
      const tableY = 398;
      doc.roundedRect(margin, tableY, contentW, 28, 6).fill(obsidian);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5)
        .text('DESCRIPTION', margin + 16, tableY + 9, { width: 220 })
        .text('SUBSCRIPTION PERIOD', margin + 240, tableY + 9, { width: 150 })
        .text('THIS PAYMENT', pageW - margin - 116, tableY + 9, { width: 100, align: 'right' });

      const rowY = tableY + 30;
      const rowH = admissionFee > 0 ? 74 : 58;
      doc.roundedRect(margin, rowY, contentW, rowH, 6).fillAndStroke('#FFFFFF', border);

      const planName = plan.name || 'Gym Membership Plan';
      const planDesc = plan.description || 'Full studio membership access';
      doc.fillColor(obsidian).font('Helvetica-Bold').fontSize(10.5)
        .text(planName, margin + 16, rowY + 12, { width: 215 });
      doc.fillColor(slateMuted).font('Helvetica').fontSize(8.5)
        .text(planDesc, margin + 16, rowY + 28, { width: 215, ellipsis: true });
      if (admissionFee > 0) {
        doc.fillColor(slateDark).font('Helvetica').fontSize(8.5)
          .text(`Includes One-Time Admission Fee: ${formatMoney(admissionFee)}`, margin + 16, rowY + 44, { width: 215 });
      }

      const periodText =
        membership.startDate && membership.endDate
          ? `${formatDate(membership.startDate)} – ${formatDate(membership.endDate)}`
          : 'Active Subscription';
      doc.fillColor(slateDark).font('Helvetica-Bold').fontSize(9)
        .text(periodText, margin + 240, rowY + 16, { width: 155 });

      doc.fillColor(obsidian).font('Helvetica-Bold').fontSize(11)
        .text(formatMoney(payment.amount), pageW - margin - 116, rowY + 16, { width: 100, align: 'right' });

      // --- NOTES & SUMMARY TOTALS ---
      const summaryY = rowY + rowH + 18;
      const notesW = 248;
      const totalsW = contentW - notesW - 14;
      const totalsX = margin + notesW + 14;

      // Left Card: Notes & Payment Info
      doc.roundedRect(margin, summaryY, notesW, 118, 8).fillAndStroke(surface, border);
      doc.fillColor(slateMuted).font('Helvetica-Bold').fontSize(8)
        .text('REMARKS / COMMENTS', margin + 14, summaryY + 14, { characterSpacing: 0.8 });
      doc.fillColor(slateDark).font('Helvetica').fontSize(9)
        .text(
          payment.notes || 'Thank you for your payment. Keep this receipt for your studio records.',
          margin + 14,
          summaryY + 30,
          { width: notesW - 28, height: 48, ellipsis: true }
        );
      doc.fillColor(slateMuted).font('Helvetica').fontSize(8)
        .text(`Transaction Ref: ${payment.transactionId || payment._id}`, margin + 14, summaryY + 92, {
          width: notesW - 28,
          ellipsis: true,
        });

      // Right Card: Financial Breakdown
      doc.roundedRect(totalsX, summaryY, totalsW, 118, 8).fillAndStroke('#FFFFFF', border);

      const lineRow = (label, val, yPos, color = slateDark, bold = false) => {
        doc.fillColor(slateMuted).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
          .text(label, totalsX + 14, yPos, { width: 120 });
        doc.fillColor(color).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5)
          .text(val, totalsX + 125, yPos, { width: totalsW - 139, align: 'right' });
      };

      lineRow('Total Membership Value', formatMoney(totalAmount), summaryY + 14, slateDark, false);
      lineRow('Total Paid to Date', formatMoney(amountPaidTotal), summaryY + 32, emerald, true);
      lineRow('Remaining Balance', formatMoney(pendingAmount), summaryY + 50, pendingAmount > 0 ? amber : slateDark, pendingAmount > 0);

      // Bottom Dark + Lime Highlight Bar in Totals Card
      doc.roundedRect(totalsX, summaryY + 76, totalsW, 42, 6).fill(obsidian);
      doc.fillColor(lime).font('Helvetica-Bold').fontSize(8.5)
        .text('THIS RECEIPT', totalsX + 14, summaryY + 91);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(12)
        .text(formatMoney(payment.amount), totalsX + 110, summaryY + 89, { width: totalsW - 124, align: 'right' });

      // --- FOOTER ---
      const footerY = 748;
      doc.strokeColor(border).lineWidth(1).moveTo(margin, footerY).lineTo(pageW - margin, footerY).stroke();
      doc.fillColor(obsidian).font('Helvetica-Bold').fontSize(9)
        .text('Thank you for training with Vino Fitness Studio.', margin, footerY + 14, { width: contentW, align: 'center' });
      doc.fillColor(slateMuted).font('Helvetica').fontSize(8)
        .text(
          'This is a computer-generated official payment receipt and does not require a physical signature.',
          margin,
          footerY + 29,
          { width: contentW, align: 'center' }
        );
      doc.fillColor(slateMuted).font('Helvetica').fontSize(7.5)
        .text(
          `${gym.name || 'Vino Fitness Studio'}  •  ${gym.phone || '+91 96884 26590'}  •  ${gym.email || 'contact@vinofitness.com'}`,
          margin,
          footerY + 43,
          { width: contentW, align: 'center' }
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = { generateReceiptPdfBuffer };

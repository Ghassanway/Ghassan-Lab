import { jsPDF } from 'jspdf';
import {
  formatAnswerDisplay,
  type Question,
  type Submission,
} from '../shared/quizLogic';

const PAGE_W = 1240;
const PAGE_H = 1754;
const MARGIN_X = 56;
const MARGIN_TOP = 56;
const MARGIN_BOTTOM = 72;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 1128px

interface ColumnSpec {
  key: string;
  label: string;
  width: number;
  align: 'right' | 'center';
}

// Right-to-left column order (total = 1128px)
const COLUMNS: ColumnSpec[] = [
  { key: 'idx', label: '#', width: 48, align: 'center' },
  { key: 'name', label: 'اسم الطالب', width: 220, align: 'right' },
  { key: 'grade', label: 'الصف', width: 110, align: 'center' },
  { key: 'section', label: 'الشعبة', width: 85, align: 'center' },
  { key: 'score', label: 'الدرجة', width: 120, align: 'center' },
  { key: 'pct', label: 'النسبة', width: 85, align: 'center' },
  { key: 'answers', label: 'الأجوبة', width: 460, align: 'right' },
];

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['—'];

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        // Hard-break very long single token
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width > maxWidth && slice) {
            lines.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : ['—'];
}

function buildStudentAnswersSummary(
  submission: Submission,
  orderedQuestions: Question[]
): string {
  const answerMap = new Map(submission.answers.map((a) => [a.questionId, a]));

  if (orderedQuestions.length === 0 && submission.answers.length > 0) {
    return submission.answers
      .map(
        (ans, idx) =>
          `س${idx + 1}: ${formatAnswerDisplay(ans.questionType, ans.studentAnswer, ans.timedOut)} (${ans.pointsEarned}/${ans.maxPoints})`
      )
      .join(' · ');
  }

  return orderedQuestions
    .map((q, idx) => {
      const ans = answerMap.get(q.id);
      if (!ans) return `س${idx + 1}: —`;
      const disp = formatAnswerDisplay(q.type, ans.studentAnswer, ans.timedOut);
      return `س${idx + 1}: ${disp} (${ans.pointsEarned}/${ans.maxPoints})`;
    })
    .join(' · ');
}

function createPageCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة أداة إنشاء ملف PDF.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  return { canvas, ctx };
}

function drawHeader(
  ctx: CanvasRenderingContext2D,
  quizTitle: string,
  totalStudents: number,
  totalQuestions: number,
  avgPct: number,
  isFirstPage: boolean
): number {
  let y = MARGIN_TOP;

  ctx.fillStyle = '#0284c7';
  ctx.fillRect(PAGE_W - MARGIN_X - 6, y, 6, isFirstPage ? 64 : 42);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 28px Cairo, system-ui, sans-serif';
  ctx.fillText('امتحان يومي — كشف نتائج الطلاب', PAGE_W - MARGIN_X - 20, y + 18);

  ctx.fillStyle = '#475569';
  ctx.font = '500 16px Cairo, system-ui, sans-serif';
  const dateLabel = new Date().toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  ctx.fillText(
    `${quizTitle}  ·  تاريخ التصدير: ${dateLabel}`,
    PAGE_W - MARGIN_X - 20,
    y + 48
  );

  y += isFirstPage ? 84 : 60;

  if (isFirstPage) {
    // Summary metrics strip
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.fillRect(MARGIN_X, y, CONTENT_W, 64);
    ctx.strokeRect(MARGIN_X, y, CONTENT_W, 64);

    const metrics = [
      { label: 'عدد الطلاب', value: String(totalStudents) },
      { label: 'عدد الأسئلة', value: String(totalQuestions) },
      { label: 'متوسط الدرجات', value: `${avgPct}%` },
    ];
    const cellW = CONTENT_W / 3;

    metrics.forEach((m, idx) => {
      const cellRight = PAGE_W - MARGIN_X - idx * cellW;
      const cellCenter = cellRight - cellW / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748b';
      ctx.font = '500 14px Cairo, system-ui, sans-serif';
      ctx.fillText(m.label, cellCenter, y + 20);

      ctx.fillStyle = idx === 2 ? '#0284c7' : '#0f172a';
      ctx.font = '700 22px Cairo, system-ui, sans-serif';
      ctx.fillText(m.value, cellCenter, y + 45);
    });

    y += 84;
  }

  return y;
}

function drawTableHeader(ctx: CanvasRenderingContext2D, y: number): number {
  const rowH = 44;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(MARGIN_X, y, CONTENT_W, rowH);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 15px Cairo, system-ui, sans-serif';

  let colRight = PAGE_W - MARGIN_X;
  for (const col of COLUMNS) {
    if (col.align === 'center') {
      ctx.textAlign = 'center';
      ctx.fillText(col.label, colRight - col.width / 2, y + rowH / 2);
    } else {
      ctx.textAlign = 'right';
      ctx.fillText(col.label, colRight - 10, y + rowH / 2);
    }
    colRight -= col.width;
  }

  return y + rowH;
}

export async function exportSubmissionsPdf(options: {
  quizTitle: string;
  submissions: Submission[];
  questions: Question[];
}): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const { quizTitle, submissions, questions } = options;
  const orderedQuestions = [...questions].sort((a, b) => a.order - b.order);

  const avgPct =
    submissions.length > 0
      ? Math.round(
          submissions.reduce(
            (sum, s) => sum + (s.maxScore > 0 ? (s.totalScore / s.maxScore) * 100 : 0),
            0
          ) / submissions.length
        )
      : 0;

  const pages: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }[] = [];

  let currentPage = createPageCanvas();
  pages.push(currentPage);
  let y = drawHeader(
    currentPage.ctx,
    quizTitle,
    submissions.length,
    orderedQuestions.length,
    avgPct,
    true
  );
  y = drawTableHeader(currentPage.ctx, y);

  submissions.forEach((sub, rowIdx) => {
    const ctx = currentPage.ctx;
    ctx.font = '500 14px Cairo, system-ui, sans-serif';
    const summaryText = buildStudentAnswersSummary(sub, orderedQuestions);
    const answersColWidth = COLUMNS[COLUMNS.length - 1].width - 20;
    const answerLines = wrapTextLines(ctx, summaryText, answersColWidth);

    const nameLines = wrapTextLines(ctx, sub.studentName, COLUMNS[1].width - 20);
    const lineCount = Math.max(1, answerLines.length, nameLines.length);
    const lineH = 22;
    const rowH = Math.max(46, lineCount * lineH + 20);

    if (y + rowH > PAGE_H - MARGIN_BOTTOM) {
      currentPage = createPageCanvas();
      pages.push(currentPage);
      y = drawHeader(
        currentPage.ctx,
        quizTitle,
        submissions.length,
        orderedQuestions.length,
        avgPct,
        false
      );
      y = drawTableHeader(currentPage.ctx, y);
    }

    const activeCtx = currentPage.ctx;
    activeCtx.fillStyle = rowIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
    activeCtx.fillRect(MARGIN_X, y, CONTENT_W, rowH);

    activeCtx.strokeStyle = '#e2e8f0';
    activeCtx.lineWidth = 1;
    activeCtx.beginPath();
    activeCtx.moveTo(MARGIN_X, y + rowH);
    activeCtx.lineTo(PAGE_W - MARGIN_X, y + rowH);
    activeCtx.stroke();

    const pct = sub.maxScore > 0 ? Math.round((sub.totalScore / sub.maxScore) * 100) : 0;

    let colRight = PAGE_W - MARGIN_X;
    for (const col of COLUMNS) {
      const centerX = colRight - col.width / 2;
      const rightPadX = colRight - 10;

      if (col.key === 'idx') {
        activeCtx.textAlign = 'center';
        activeCtx.fillStyle = '#64748b';
        activeCtx.font = '600 14px Cairo, system-ui, sans-serif';
        activeCtx.fillText(String(rowIdx + 1), centerX, y + rowH / 2);
      } else if (col.key === 'name') {
        activeCtx.textAlign = 'right';
        activeCtx.fillStyle = '#0f172a';
        activeCtx.font = '700 15px Cairo, system-ui, sans-serif';
        const startY = y + (rowH - nameLines.length * lineH) / 2 + lineH / 2;
        nameLines.forEach((line, li) => {
          activeCtx.fillText(line, rightPadX, startY + li * lineH);
        });
      } else if (col.key === 'grade') {
        activeCtx.textAlign = 'center';
        activeCtx.fillStyle = '#334155';
        activeCtx.font = '500 14px Cairo, system-ui, sans-serif';
        activeCtx.fillText(sub.grade, centerX, y + rowH / 2);
      } else if (col.key === 'section') {
        activeCtx.textAlign = 'center';
        activeCtx.fillStyle = '#334155';
        activeCtx.font = '500 14px Cairo, system-ui, sans-serif';
        activeCtx.fillText(sub.section, centerX, y + rowH / 2);
      } else if (col.key === 'score') {
        activeCtx.textAlign = 'center';
        activeCtx.fillStyle = '#0284c7';
        activeCtx.font = '700 15px Cairo, system-ui, sans-serif';
        activeCtx.direction = 'ltr';
        activeCtx.fillText(`${sub.totalScore} / ${sub.maxScore}`, centerX, y + rowH / 2);
        activeCtx.direction = 'rtl';
      } else if (col.key === 'pct') {
        activeCtx.textAlign = 'center';
        activeCtx.fillStyle = '#0f172a';
        activeCtx.font = '600 14px Cairo, system-ui, sans-serif';
        activeCtx.direction = 'ltr';
        activeCtx.fillText(`${pct}%`, centerX, y + rowH / 2);
        activeCtx.direction = 'rtl';
      } else if (col.key === 'answers') {
        activeCtx.textAlign = 'right';
        activeCtx.fillStyle = '#334155';
        activeCtx.font = '500 13.5px Cairo, system-ui, sans-serif';
        const startY = y + (rowH - answerLines.length * lineH) / 2 + lineH / 2;
        answerLines.forEach((line, li) => {
          activeCtx.fillText(line, rightPadX, startY + li * lineH);
        });
      }

      colRight -= col.width;
    }

    y += rowH;
  });

  // Draw page numbers and assemble PDF
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const totalPages = pages.length;
  pages.forEach((pageObj, index) => {
    const { canvas, ctx } = pageObj;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    ctx.font = '500 13px Cairo, system-ui, sans-serif';
    ctx.fillText(
      `صفحة ${index + 1} من ${totalPages}  ·  امتحان يومي`,
      PAGE_W / 2,
      PAGE_H - 34
    );

    if (index > 0) {
      pdf.addPage();
    }
    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  const dateSlug = new Date().toISOString().slice(0, 10);
  pdf.save(`نتائج-امتحان-يومي-${dateSlug}.pdf`);
}

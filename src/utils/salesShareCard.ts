import { formatDateID, formatIDR, formatPct } from './format';

export type ShareCardMode = 'combined' | 'mtd' | 'daily';

export interface ShareBucket {
  label: string;
  budget: number;
  actual: number;
  lastYear: number;
  lastMonth: number;
  achievementPct: number;
  varBudget: number;
  varBudgetPct: number;
  varLY: number;
  growthYoY: number;
  varLM: number;
  growthMoM: number;
  sharePct?: number;
}

export interface SalesSharePayload {
  mode: ShareCardMode;
  scopeLabel: string;
  selectedDate: string;
  monthLabel: string;
  mtdRangeLabel: string;
  mtdBakery: ShareBucket;
  mtdHotFood: ShareBucket;
  mtdFoodService: ShareBucket;
  dailyBakery: ShareBucket;
  dailyHotFood: ShareBucket;
  dailyFoodService: ShareBucket;
  selectedMtd: ShareBucket;
  selectedDaily: ShareBucket;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawPillText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bg: string,
  fg: string,
) {
  ctx.save();
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const tw = ctx.measureText(text).width;
  const padX = 14;
  const h = 34;
  ctx.fillStyle = bg;
  roundRect(ctx, x, y, tw + padX * 2, h, 8);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + h / 2 + 1);
  ctx.restore();
  return tw + padX * 2;
}

function drawComparisonBarChart(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  subtitle: string,
  groups: Array<{ label: string; bars: Array<{ name: string; value: number; color: string }> }>,
) {
  ctx.fillStyle = '#111827';
  roundRect(ctx, x, y, w, h, 18);
  ctx.fill();
  ctx.strokeStyle = '#1F2D45';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 18);
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(title, x + 28, y + 40);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 16px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, x + 28, y + 66);

  // Legend top-right
  const legendItems = groups[0]?.bars || [];
  let lx = x + w - 28;
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  [...legendItems].reverse().forEach((bar) => {
    const labelW = ctx.measureText(bar.name).width;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(bar.name, lx, y + 40);
    ctx.fillStyle = bar.color;
    roundRect(ctx, lx - labelW - 22, y + 28, 14, 14, 3);
    ctx.fill();
    lx -= labelW + 38;
  });

  const chartLeft = x + 36;
  const chartRight = x + w - 36;
  const chartTop = y + 108;
  const chartBottom = y + h - 56;
  const chartH = chartBottom - chartTop;
  const chartW = chartRight - chartLeft;

  const maxVal = Math.max(
    1,
    ...groups.flatMap((g) => g.bars.map((b) => Math.max(0, b.value))),
  );

  // Gridlines
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const gy = chartTop + (chartH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(chartLeft, gy);
    ctx.lineTo(chartRight, gy);
    ctx.stroke();
  }

  const groupW = chartW / Math.max(1, groups.length);
  groups.forEach((g, gi) => {
    const barCount = Math.max(1, g.bars.length);
    const innerPad = Math.min(34, groupW * 0.14);
    const usableW = groupW - innerPad * 2;
    const gap = Math.min(10, usableW * 0.06);
    const barW = Math.max(14, (usableW - gap * (barCount - 1)) / barCount);
    const groupStartX = chartLeft + gi * groupW + innerPad;

    g.bars.forEach((b, bi) => {
      const val = Math.max(0, b.value);
      const bh = Math.max(val > 0 ? 6 : 2, (val / maxVal) * (chartH - 22));
      const bx = groupStartX + bi * (barW + gap);
      const by = chartBottom - bh;

      ctx.fillStyle = b.color;
      roundRect(ctx, bx, by, barW, bh, 6);
      ctx.fill();

      // Compact value above bar
      const valText = formatIDR(val, true).replace('Rp ', '');
      ctx.fillStyle = bi === g.bars.length - 1 ? '#FDE68A' : '#CBD5E1';
      ctx.font = `600 ${barCount >= 4 ? 11 : 13}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(valText, bx + barW / 2, by - 7);
    });

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(g.label, chartLeft + gi * groupW + groupW / 2, chartBottom + 30);
  });

  ctx.textAlign = 'left';
}

function drawDeptRowCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  accent: string,
  bucket: ShareBucket,
  showShare?: boolean,
) {
  ctx.fillStyle = '#111827';
  roundRect(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = '#1F2D45';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 16);
  ctx.stroke();

  // Top accent bar inside card
  ctx.fillStyle = accent;
  roundRect(ctx, x + 22, y + 20, 6, 26, 3);
  ctx.fill();

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(title, x + 40, y + 40);

  if (showShare && typeof bucket.sharePct === 'number') {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 15px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(`Share ${formatPct(bucket.sharePct)}`, x + 40, y + 63);
  }

  const achOk = bucket.achievementPct >= 100;
  ctx.textAlign = 'right';
  ctx.font = '700 24px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = achOk ? '#34D399' : '#FBBF24';
  ctx.fillText(formatPct(bucket.achievementPct), x + w - 22, y + 42);
  ctx.textAlign = 'left';

  // Main Actual value
  ctx.fillStyle = accent;
  ctx.font = '700 34px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(formatIDR(bucket.actual, true), x + 24, y + 114);

  // Progress bar vs budget
  const barY = y + 132;
  const barW = w - 48;
  ctx.fillStyle = '#1E293B';
  roundRect(ctx, x + 24, barY, barW, 10, 5);
  ctx.fill();
  const fillPct = Math.min(1, Math.max(0, bucket.achievementPct / 100));
  if (fillPct > 0) {
    ctx.fillStyle = achOk ? '#10B981' : accent;
    roundRect(ctx, x + 24, barY, Math.max(10, barW * fillPct), 10, 5);
    ctx.fill();
  }

  // Metric rows
  const stats = [
    {
      label: 'Budget',
      val: formatIDR(bucket.budget, true),
      delta: `${bucket.varBudget >= 0 ? '+' : ''}${formatIDR(bucket.varBudget, true)} (${formatPct(bucket.varBudgetPct, true)})`,
      ok: bucket.varBudget >= 0,
    },
    {
      label: 'Last Year (YoY)',
      val: formatIDR(bucket.lastYear, true),
      delta: `${bucket.varLY >= 0 ? '+' : ''}${formatIDR(bucket.varLY, true)} (${formatPct(bucket.growthYoY, true)})`,
      ok: bucket.varLY >= 0,
    },
    {
      label: 'Last Month (MoM)',
      val: formatIDR(bucket.lastMonth, true),
      delta: `${bucket.varLM >= 0 ? '+' : ''}${formatIDR(bucket.varLM, true)} (${formatPct(bucket.growthMoM, true)})`,
      ok: bucket.varLM >= 0,
    },
  ];

  let ry = y + 174;
  stats.forEach((st) => {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 15px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(st.label, x + 24, ry);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 15px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(st.val, x + w - 24, ry);

    ctx.fillStyle = st.ok ? '#34D399' : '#FB7185';
    ctx.font = '600 13px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(st.delta, x + w - 24, ry + 19);
    ry += 44;
  });
  ctx.textAlign = 'left';
}

export function renderSalesShareCardDataUrl(payload: SalesSharePayload): string {
  const W = 1080;
  const H = payload.mode === 'combined' ? 1420 : 1220;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#090F1E');
  bg.addColorStop(1, '#0F172A');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle top gold hairline
  const topLine = ctx.createLinearGradient(0, 0, W, 0);
  topLine.addColorStop(0, '#D4AF37');
  topLine.addColorStop(0.55, '#3B82F6');
  topLine.addColorStop(1, '#10B981');
  ctx.fillStyle = topLine;
  ctx.fillRect(0, 0, W, 8);

  // Header
  const modeTitle =
    payload.mode === 'mtd'
      ? 'LAPORAN PENJUALAN MTD'
      : payload.mode === 'daily'
        ? 'PENCAPAIAN PENJUALAN HARIAN'
        : 'RINGKASAN KPI PENJUALAN FOOD SERVICE';

  ctx.fillStyle = '#E5C158';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText('FOOD SERVICE MANAGEMENT', 48, 64);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 38px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText(modeTitle, 48, 112);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 20px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${payload.scopeLabel} · Acuan ${formatDateID(payload.selectedDate)} · ${payload.mtdRangeLabel}`,
    48,
    146,
  );

  // Top-right badge
  const primaryBucket =
    payload.mode === 'daily' ? payload.dailyFoodService : payload.mtdFoodService;
  const achLabel = `Food Service ${formatPct(primaryBucket.achievementPct)}`;
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const estW = ctx.measureText(achLabel).width + 28;
  drawPillText(
    ctx,
    achLabel,
    W - 48 - estW,
    56,
    primaryBucket.achievementPct >= 100 ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.2)',
    primaryBucket.achievementPct >= 100 ? '#34D399' : '#FBBF24',
  );

  const cardW = (W - 96 - 24) / 3;

  if (payload.mode === 'mtd') {
    // 3 MTD scorecards
    drawDeptRowCard(ctx, 48, 180, cardW, 306, 'Bakery', '#E5C158', payload.mtdBakery, true);
    drawDeptRowCard(
      ctx,
      48 + cardW + 12,
      180,
      cardW,
      306,
      'Hot Food',
      '#60A5FA',
      payload.mtdHotFood,
      true,
    );
    drawDeptRowCard(
      ctx,
      48 + (cardW + 12) * 2,
      180,
      cardW,
      306,
      'Food Service',
      '#34D399',
      payload.mtdFoodService,
      false,
    );

    // Full MTD Chart
    drawComparisonBarChart(
      ctx,
      48,
      516,
      W - 96,
      440,
      `Perbandingan MTD — ${payload.monthLabel}`,
      'Budget vs Last Year vs Last Month vs Actual (Rp)',
      [
        {
          label: 'Bakery',
          bars: [
            { name: 'Budget', value: payload.mtdBakery.budget, color: '#475569' },
            { name: 'Last Year', value: payload.mtdBakery.lastYear, color: '#3B82F6' },
            { name: 'Last Month', value: payload.mtdBakery.lastMonth, color: '#A855F7' },
            { name: 'Actual', value: payload.mtdBakery.actual, color: '#D4AF37' },
          ],
        },
        {
          label: 'Hot Food',
          bars: [
            { name: 'Budget', value: payload.mtdHotFood.budget, color: '#475569' },
            { name: 'Last Year', value: payload.mtdHotFood.lastYear, color: '#3B82F6' },
            { name: 'Last Month', value: payload.mtdHotFood.lastMonth, color: '#A855F7' },
            { name: 'Actual', value: payload.mtdHotFood.actual, color: '#D4AF37' },
          ],
        },
        {
          label: 'Food Service',
          bars: [
            { name: 'Budget', value: payload.mtdFoodService.budget, color: '#475569' },
            { name: 'Last Year', value: payload.mtdFoodService.lastYear, color: '#3B82F6' },
            { name: 'Last Month', value: payload.mtdFoodService.lastMonth, color: '#A855F7' },
            { name: 'Actual', value: payload.mtdFoodService.actual, color: '#10B981' },
          ],
        },
      ],
    );

    // Mix bar at bottom
    const mixY = 990;
    ctx.fillStyle = '#111827';
    roundRect(ctx, 48, mixY, W - 96, 130, 16);
    ctx.fill();
    ctx.strokeStyle = '#1F2D45';
    ctx.lineWidth = 2;
    roundRect(ctx, 48, mixY, W - 96, 130, 16);
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText('Kontribusi Penjualan terhadap Divisi Food Service (MTD)', 76, mixY + 40);

    const bShare = Math.min(100, Math.max(0, payload.mtdBakery.sharePct || 0));
    const hShare = Math.min(100, Math.max(0, payload.mtdHotFood.sharePct || 0));
    const barTrackW = W - 152;
    ctx.fillStyle = '#1E293B';
    roundRect(ctx, 76, mixY + 58, barTrackW, 24, 12);
    ctx.fill();
    if (bShare > 0) {
      ctx.fillStyle = '#D4AF37';
      roundRect(ctx, 76, mixY + 58, Math.max(18, (barTrackW * bShare) / 100), 24, 12);
      ctx.fill();
    }
    if (hShare > 0) {
      const bxEnd = (barTrackW * bShare) / 100;
      ctx.fillStyle = '#3B82F6';
      ctx.fillRect(76 + bxEnd, mixY + 58, Math.max(0, (barTrackW * hShare) / 100), 24);
    }
    ctx.font = '600 17px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = '#E5C158';
    ctx.fillText(`Bakery: ${formatPct(bShare)} (${formatIDR(payload.mtdBakery.actual, true)})`, 76, mixY + 108);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#60A5FA';
    ctx.fillText(
      `Hot Food: ${formatPct(hShare)} (${formatIDR(payload.mtdHotFood.actual, true)})`,
      W - 76,
      mixY + 108,
    );
    ctx.textAlign = 'left';
  } else if (payload.mode === 'daily') {
    drawDeptRowCard(ctx, 48, 180, cardW, 306, 'Bakery', '#E5C158', payload.dailyBakery, true);
    drawDeptRowCard(
      ctx,
      48 + cardW + 12,
      180,
      cardW,
      306,
      'Hot Food',
      '#60A5FA',
      payload.dailyHotFood,
      true,
    );
    drawDeptRowCard(
      ctx,
      48 + (cardW + 12) * 2,
      180,
      cardW,
      306,
      'Food Service',
      '#34D399',
      payload.dailyFoodService,
      false,
    );

    drawComparisonBarChart(
      ctx,
      48,
      516,
      W - 96,
      460,
      `Pencapaian Harian — ${formatDateID(payload.selectedDate)}`,
      'Daily Budget vs Actual Sales per Departemen (Rp)',
      [
        {
          label: 'Bakery',
          bars: [
            { name: 'Budget', value: payload.dailyBakery.budget, color: '#475569' },
            { name: 'Actual', value: payload.dailyBakery.actual, color: '#D4AF37' },
          ],
        },
        {
          label: 'Hot Food',
          bars: [
            { name: 'Budget', value: payload.dailyHotFood.budget, color: '#475569' },
            { name: 'Actual', value: payload.dailyHotFood.actual, color: '#3B82F6' },
          ],
        },
        {
          label: 'Food Service',
          bars: [
            { name: 'Budget', value: payload.dailyFoodService.budget, color: '#475569' },
            { name: 'Actual', value: payload.dailyFoodService.actual, color: '#10B981' },
          ],
        },
      ],
    );

    // Achievement highlight strip
    const boxY = 1006;
    ctx.fillStyle = '#111827';
    roundRect(ctx, 48, boxY, W - 96, 120, 16);
    ctx.fill();
    ctx.strokeStyle = '#1F2D45';
    ctx.lineWidth = 2;
    roundRect(ctx, 48, boxY, W - 96, 120, 16);
    ctx.stroke();

    const cols = [
      { label: 'Bakery Achievement', val: payload.dailyBakery },
      { label: 'Hot Food Achievement', val: payload.dailyHotFood },
      { label: 'Food Service Achievement', val: payload.dailyFoodService },
    ];
    cols.forEach((c, idx) => {
      const cx = 48 + idx * ((W - 96) / 3) + (W - 96) / 6;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 16px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
      ctx.fillText(c.label, cx, boxY + 42);
      ctx.fillStyle = c.val.achievementPct >= 100 ? '#34D399' : '#FBBF24';
      ctx.font = '700 30px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(formatPct(c.val.achievementPct), cx, boxY + 80);
      ctx.fillStyle = c.val.varBudget >= 0 ? '#34D399' : '#FB7185';
      ctx.font = '600 14px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(
        `${c.val.varBudget >= 0 ? '+' : ''}${formatIDR(c.val.varBudget, true)}`,
        cx,
        boxY + 104,
      );
    });
    ctx.textAlign = 'left';
  } else {
    // Combined Executive Summary (both charts + summary cards)
    drawDeptRowCard(ctx, 48, 178, cardW, 300, 'Bakery (MTD)', '#E5C158', payload.mtdBakery, true);
    drawDeptRowCard(
      ctx,
      48 + cardW + 12,
      178,
      cardW,
      300,
      'Hot Food (MTD)',
      '#60A5FA',
      payload.mtdHotFood,
      true,
    );
    drawDeptRowCard(
      ctx,
      48 + (cardW + 12) * 2,
      178,
      cardW,
      300,
      'Food Service (MTD)',
      '#34D399',
      payload.mtdFoodService,
      false,
    );

    drawComparisonBarChart(
      ctx,
      48,
      504,
      W - 96,
      380,
      `Month-to-Date — ${payload.monthLabel}`,
      'Budget vs LY vs LM vs Actual (Rp)',
      [
        {
          label: 'Bakery',
          bars: [
            { name: 'Budget', value: payload.mtdBakery.budget, color: '#475569' },
            { name: 'LY', value: payload.mtdBakery.lastYear, color: '#3B82F6' },
            { name: 'LM', value: payload.mtdBakery.lastMonth, color: '#A855F7' },
            { name: 'Actual', value: payload.mtdBakery.actual, color: '#D4AF37' },
          ],
        },
        {
          label: 'Hot Food',
          bars: [
            { name: 'Budget', value: payload.mtdHotFood.budget, color: '#475569' },
            { name: 'LY', value: payload.mtdHotFood.lastYear, color: '#3B82F6' },
            { name: 'LM', value: payload.mtdHotFood.lastMonth, color: '#A855F7' },
            { name: 'Actual', value: payload.mtdHotFood.actual, color: '#D4AF37' },
          ],
        },
        {
          label: 'Food Service',
          bars: [
            { name: 'Budget', value: payload.mtdFoodService.budget, color: '#475569' },
            { name: 'LY', value: payload.mtdFoodService.lastYear, color: '#3B82F6' },
            { name: 'LM', value: payload.mtdFoodService.lastMonth, color: '#A855F7' },
            { name: 'Actual', value: payload.mtdFoodService.actual, color: '#10B981' },
          ],
        },
      ],
    );

    drawComparisonBarChart(
      ctx,
      48,
      910,
      W - 96,
      370,
      `Daily Achievement — ${formatDateID(payload.selectedDate)}`,
      'Daily Budget vs Actual Sales (Rp)',
      [
        {
          label: `Bakery (${formatPct(payload.dailyBakery.achievementPct)})`,
          bars: [
            { name: 'Budget', value: payload.dailyBakery.budget, color: '#475569' },
            { name: 'Actual', value: payload.dailyBakery.actual, color: '#D4AF37' },
          ],
        },
        {
          label: `Hot Food (${formatPct(payload.dailyHotFood.achievementPct)})`,
          bars: [
            { name: 'Budget', value: payload.dailyHotFood.budget, color: '#475569' },
            { name: 'Actual', value: payload.dailyHotFood.actual, color: '#3B82F6' },
          ],
        },
        {
          label: `Food Service (${formatPct(payload.dailyFoodService.achievementPct)})`,
          bars: [
            { name: 'Budget', value: payload.dailyFoodService.budget, color: '#475569' },
            { name: 'Actual', value: payload.dailyFoodService.actual, color: '#10B981' },
          ],
        },
      ],
    );
  }

  // Footer
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(48, H - 72);
  ctx.lineTo(W - 48, H - 72);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = '500 16px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText('Food Service Department · Laporan KPI Penjualan Otomatis', 48, H - 38);
  ctx.textAlign = 'right';
  ctx.fillText(`Dibuat ${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date())}`, W - 48, H - 38);
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png', 1.0);
}

export async function dataUrlToFile(dataUrl: string, fileName: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], fileName, { type: 'image/png' });
}

export function buildWhatsAppSummaryText(payload: SalesSharePayload): string {
  const line = (title: string, b: ShareBucket) =>
    [
      `*${title}*`,
      `Actual: ${formatIDR(b.actual)}`,
      `Budget: ${formatIDR(b.budget)} (${b.varBudget >= 0 ? '+' : ''}${formatIDR(b.varBudget)} | ${formatPct(b.achievementPct)})`,
      `vs LY: ${b.varLY >= 0 ? '+' : ''}${formatIDR(b.varLY)} (${formatPct(b.growthYoY, true)})`,
      `vs LM: ${b.varLM >= 0 ? '+' : ''}${formatIDR(b.varLM)} (${formatPct(b.growthMoM, true)})`,
    ].join('\n');

  const sections: string[] = [
    `*LAPORAN SALES KPI — FOOD SERVICE*`,
    `Tanggal: ${formatDateID(payload.selectedDate)}`,
    `Periode MTD: ${payload.mtdRangeLabel}`,
  ];

  if (payload.mode === 'daily' || payload.mode === 'combined') {
    sections.push(
      '',
      '— *DAILY ACHIEVEMENT* —',
      line('Bakery (Daily)', payload.dailyBakery),
      '',
      line('Hot Food (Daily)', payload.dailyHotFood),
      '',
      line('Food Service Total (Daily)', payload.dailyFoodService),
    );
  }
  if (payload.mode === 'mtd' || payload.mode === 'combined') {
    sections.push(
      '',
      '— *MONTH-TO-DATE (MTD)* —',
      line('Bakery (MTD)', payload.mtdBakery),
      '',
      line('Hot Food (MTD)', payload.mtdHotFood),
      '',
      line('Food Service Total (MTD)', payload.mtdFoodService),
    );
  }
  return sections.join('\n');
}

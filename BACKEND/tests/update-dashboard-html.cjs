const fs = require('fs');
const filePath = 'd:/SmritiCare/FRONTED/family-dashboard.html';
let content = fs.readFileSync(filePath, 'utf8');

const target = '<div class="patient-status-row">';
if (content.includes(target) && !content.includes('id="engagement-level-badge"')) {
  const replacement = '<div class="patient-status-row">\n' +
    '          <span id="engagement-level-badge" class="badge-status" style="background: #e0f2fe; color: #0369a1; font-weight: 700;">MODERATE</span>\n' +
    '          <span class="badge-status" style="background: #fef3c7; color: #b45309; font-weight: 600;">Adaptive: <strong id="difficulty-badge">medium</strong> (<span id="adaptive-level">Level 2</span>)</span>';
  content = content.replace(target, replacement);
}

const chartTarget = '<div class="chart-bars-wrap" id="chartBarsWrap">';
if (content.includes(chartTarget) && !content.includes('id="weekly-chart-container"')) {
  const replacement = '<div id="weekly-chart-container" style="display:flex; gap:8px; margin-bottom:12px; height:80px; align-items:flex-end;"></div>\n          ' + chartTarget;
  content = content.replace(chartTarget, replacement);
}

const tableTarget = '<div class="day-detail-box" id="dayDetailBox" style="margin-top: 1rem;">';
if (content.includes(tableTarget) && !content.includes('id="daily-activity-table"')) {
  const replacement = '<table id="daily-activity-table" style="width:100%; margin-top:1rem; font-size:0.85rem; border-collapse:collapse;"></table>\n          ' + tableTarget;
  content = content.replace(tableTarget, replacement);
}

fs.writeFileSync(filePath, content, 'utf8');
console.log('Successfully updated family-dashboard.html with required IDs!');

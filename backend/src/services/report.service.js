import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

/**
 * Report definitions shared by every export format. Each column declares the
 * source key on the row object plus a human label used as the header.
 */
export const REPORT_COLUMNS = {
  projects: [
    { key: "name", label: "Project" },
    { key: "code", label: "Code" },
    { key: "status", label: "Status" },
    { key: "priority", label: "Priority" },
    { key: "memberCount", label: "Members" },
    { key: "totalTasks", label: "Total Tasks" },
    { key: "completedTasks", label: "Completed" },
    { key: "remainingTasks", label: "Remaining" },
    { key: "blockedTasks", label: "Blocked" },
    { key: "overdueTasks", label: "Overdue" },
    { key: "completionPercentage", label: "Completion %" },
    { key: "startDate", label: "Start Date" },
    { key: "endDate", label: "End Date" },
    { key: "estimatedCompletionDate", label: "Est. Completion" },
  ],
  employees: [
    { key: "name", label: "Employee" },
    { key: "email", label: "Email" },
    { key: "role", label: "Role" },
    { key: "status", label: "Status" },
    { key: "totalTasks", label: "Total Tasks" },
    { key: "completedTasks", label: "Completed" },
    { key: "assignedWorkload", label: "Open Workload" },
    { key: "overdueTasks", label: "Overdue" },
    { key: "completionRate", label: "Completion %" },
    { key: "averageCompletionHours", label: "Avg Completion (h)" },
    { key: "productivityScore", label: "Productivity" },
  ],
  teams: [
    { key: "projectName", label: "Project" },
    { key: "memberName", label: "Member" },
    { key: "role", label: "Role" },
    { key: "totalTasks", label: "Total Tasks" },
    { key: "completedTasks", label: "Completed" },
    { key: "openTasks", label: "Open" },
    { key: "completionRate", label: "Completion %" },
    { key: "workloadShare", label: "Workload Share %" },
  ],
  tasks: [
    { key: "title", label: "Task" },
    { key: "projectName", label: "Project" },
    { key: "assigneeName", label: "Assignee" },
    { key: "status", label: "Status" },
    { key: "priority", label: "Priority" },
    { key: "dueDate", label: "Due Date" },
    { key: "completedAt", label: "Completed At" },
    { key: "isOverdue", label: "Overdue" },
    { key: "createdAt", label: "Created At" },
  ],
};

/** Renders a cell value into a flat, printable string. */
const formatValue = (value) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 19).replace("T", " ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
};

/** RFC 4180 quoting: wrap in quotes and double any embedded quote. */
const csvEscape = (value) => {
  const str = formatValue(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};

export const toCSV = (rows, columns) => {
  const header = columns.map((c) => csvEscape(c.label)).join(",");
  const body = rows.map((row) =>
    columns.map((c) => csvEscape(row[c.key])).join(","),
  );
  // Leading BOM so Excel opens UTF-8 content correctly.
  return `﻿${[header, ...body].join("\r\n")}`;
};

export const toExcelBuffer = async (rows, columns, { title, subtitle } = {}) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Taskly";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(title || "Report");

  if (title) {
    sheet.mergeCells(1, 1, 1, columns.length);
    const cell = sheet.getCell(1, 1);
    cell.value = title;
    cell.font = { size: 14, bold: true };
    cell.alignment = { vertical: "middle" };

    sheet.mergeCells(2, 1, 2, columns.length);
    const sub = sheet.getCell(2, 1);
    sub.value = subtitle || `Generated ${new Date().toISOString()}`;
    sub.font = { size: 10, color: { argb: "FF666666" } };
    sheet.addRow([]);
  }

  const headerRow = sheet.addRow(columns.map((c) => c.label));
  headerRow.font = { bold: true };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFEFEFEF" },
    };
    cell.border = { bottom: { style: "thin", color: { argb: "FFCCCCCC" } } };
  });

  rows.forEach((row) => {
    sheet.addRow(columns.map((c) => formatValue(row[c.key])));
  });

  columns.forEach((c, index) => {
    const maxLen = Math.max(
      c.label.length,
      ...rows.map((row) => formatValue(row[c.key]).length),
    );
    sheet.getColumn(index + 1).width = Math.min(Math.max(maxLen + 2, 10), 40);
  });

  sheet.views = [{ state: "frozen", ySplit: title ? 4 : 1 }];

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
};

/**
 * Renders a simple tabular PDF. Columns are laid out proportionally to the
 * page width and long values are truncated rather than wrapped, keeping every
 * record on a single row.
 */
export const toPDFBuffer = (rows, columns, { title, subtitle } = {}) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30 });
    const chunks = [];

    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const colWidth = pageWidth / columns.length;
    const rowHeight = 18;

    doc.fontSize(16).text(title || "Taskly Report", { align: "left" });
    doc
      .fontSize(9)
      .fillColor("#666666")
      .text(subtitle || `Generated ${new Date().toISOString()}`);
    doc.moveDown(0.5);
    doc.fillColor("#000000");

    const drawHeader = () => {
      const y = doc.y;
      doc.rect(doc.page.margins.left, y - 2, pageWidth, rowHeight).fill("#EFEFEF");
      doc.fillColor("#000000").fontSize(8);
      columns.forEach((c, i) => {
        doc.text(c.label, doc.page.margins.left + i * colWidth + 3, y + 3, {
          width: colWidth - 6,
          ellipsis: true,
          lineBreak: false,
        });
      });
      doc.y = y + rowHeight;
    };

    drawHeader();

    doc.fontSize(8);
    rows.forEach((row, rowIndex) => {
      if (doc.y + rowHeight > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        drawHeader();
        doc.fontSize(8);
      }

      const y = doc.y;
      if (rowIndex % 2 === 1) {
        doc.rect(doc.page.margins.left, y - 2, pageWidth, rowHeight).fill("#FAFAFA");
        doc.fillColor("#000000");
      }

      columns.forEach((c, i) => {
        doc.text(
          formatValue(row[c.key]),
          doc.page.margins.left + i * colWidth + 3,
          y + 3,
          { width: colWidth - 6, ellipsis: true, lineBreak: false },
        );
      });
      doc.y = y + rowHeight;
    });

    if (!rows.length) {
      doc.moveDown().fontSize(10).fillColor("#666666").text("No records found.");
    }

    doc.end();
  });

const MIME = {
  csv: "text/csv; charset=utf-8",
  excel: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

const EXTENSION = { csv: "csv", excel: "xlsx", pdf: "pdf" };

/**
 * Streams a report in the requested format. `format` is "csv" | "excel" | "pdf".
 */
export const sendReport = async (res, { format, rows, columns, title, subtitle, fileName }) => {
  const safeName = `${fileName || "report"}-${new Date().toISOString().slice(0, 10)}.${EXTENSION[format]}`;

  let payload;
  if (format === "csv") payload = Buffer.from(toCSV(rows, columns), "utf8");
  else if (format === "excel") payload = await toExcelBuffer(rows, columns, { title, subtitle });
  else payload = await toPDFBuffer(rows, columns, { title, subtitle });

  res.setHeader("Content-Type", MIME[format]);
  res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
  res.setHeader("Content-Length", payload.length);
  return res.status(200).send(payload);
};

export const SUPPORTED_FORMATS = ["json", "csv", "excel", "pdf"];

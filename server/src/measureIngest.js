/**
 * 计量向导 V1.1：模板工作簿解析。
 *
 * 只读取数据 Sheet；说明、字段清单、示例和隐藏元数据 Sheet 不进入业务数据。
 * 每个数据 Sheet 第 1 行是中文表头，第 2 行是隐藏字段编码，第 3 行起是数据。
 */
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const READ_TEMPLATE_XLSX = `
import json, sys, unicodedata
from io import BytesIO
import openpyxl

raw = sys.stdin.buffer.read()
wb = openpyxl.load_workbook(BytesIO(raw), data_only=True)
IGNORED = {"填写说明", "数据目录", "字段清单", "数据标准", "填写示例", "_DICT", "_SYSTEM_META", "_COLUMNS"}

def cell_value(value):
    if hasattr(value, "isoformat"):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return "" if value is None else value

def text(value):
    return "" if value is None else str(value).strip()

meta = {}
if "_SYSTEM_META" in wb.sheetnames:
    ws = wb["_SYSTEM_META"]
    for row in ws.iter_rows(min_row=2, max_col=2, values_only=True):
        key = text(row[0]) if len(row) > 0 else ""
        value = row[1] if len(row) > 1 else ""
        if key and key != "meta_json":
            meta[key] = cell_value(value)
    for row in ws.iter_rows(min_row=1, max_col=2, values_only=True):
        if len(row) > 1 and text(row[0]) == "meta_json" and row[1]:
            try:
                meta.update(json.loads(str(row[1])))
            except Exception:
                pass

columns_by_sheet = {}
if "_COLUMNS" in wb.sheetnames:
    ws = wb["_COLUMNS"]
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or not text(row[0]):
            continue
        sheet = text(row[0])
        try:
            index = int(row[1]) if len(row) > 1 and row[1] not in (None, "") else 0
        except Exception:
            index = 0
        options = []
        try:
            if len(row) > 7 and row[7]:
                options = json.loads(str(row[7]))
        except Exception:
            options = []
        columns_by_sheet.setdefault(sheet, []).append({
            "index": index,
            "header": text(row[2]) if len(row) > 2 else "",
            "fieldCode": text(row[3]) if len(row) > 3 else "",
            "standardCode": text(row[4]) if len(row) > 4 else "",
            "dataType": text(row[5]) if len(row) > 5 else "",
            "required": bool(row[6]) if len(row) > 6 else False,
            "options": options
        })

sheets = []
for name in wb.sheetnames:
    if name in IGNORED:
        continue
    ws = wb[name]
    headers = []
    field_codes = []
    for cell in next(ws.iter_rows(min_row=1, max_row=1, values_only=True), ()):
        headers.append(text(cell) if cell is not None else "")
    for cell in next(ws.iter_rows(min_row=2, max_row=2, values_only=True), ()):
        field_codes.append(text(cell) if cell is not None else "")
    meta_columns = {int(item.get("index") or 0): item for item in (columns_by_sheet.get(name) or [])}
    columns = []
    for index, header in enumerate(headers):
        column_meta = meta_columns.get(index + 1) or {}
        columns.append({
            "index": index + 1,
            "header": header,
            "fieldCode": (field_codes[index] if index < len(field_codes) else "") or column_meta.get("fieldCode") or "",
            "standardCode": column_meta.get("standardCode") or "",
            "dataType": column_meta.get("dataType") or "",
            "required": bool(column_meta.get("required")),
            "options": column_meta.get("options") or []
        })
    rows = []
    max_row = min(ws.max_row or 0, 5000)
    for row_index, row in enumerate(ws.iter_rows(min_row=3, max_row=max_row, values_only=True), start=3):
        values = [cell_value(cell) for cell in row]
        if all(value == "" or value is None for value in values):
            continue
        raw_row = {}
        code_values = {}
        for index, column in enumerate(columns):
            header = headers[index] if index < len(headers) else (column.get("header") or "")
            field_code = (field_codes[index] if index < len(field_codes) else "") or column.get("fieldCode") or ""
            value = values[index] if index < len(values) else ""
            if header:
                raw_row[header] = value
            if field_code:
                code_values[field_code] = value
        rows.append({
            "excelRow": row_index,
            "values": code_values,
            "raw": raw_row
        })
    if not rows:
        continue
    sheets.append({
        "sheet": name,
        "headers": headers,
        "fieldCodes": field_codes,
        "columns": columns,
        "rows": rows
    })

print(json.dumps({"meta": meta, "sheets": sheets}, ensure_ascii=False))
`;

export function parseTemplateWorkbook(buffer) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3"), ["-c", READ_TEMPLATE_XLSX], {
      cwd: root,
      env: { ...process.env, PYTHONPATH: root + path.delimiter + (process.env.PYTHONPATH || "") }
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(Object.assign(new Error("模板工作簿读取失败：" + (err || out || "").trim().slice(-300)), { status: 400 }));
        return;
      }
      try {
        resolve(JSON.parse(out.trim().split("\n").pop()));
      } catch (parseError) {
        reject(Object.assign(new Error("模板工作簿解析失败"), { status: 400 }));
      }
    });
    child.stdin.end(buffer);
  });
}

function text(value) {
  return value == null ? "" : String(value).trim();
}

function firstValue(values, names) {
  for (const name of names) {
    if (values[name] != null && values[name] !== "") return values[name];
  }
  return "";
}

/**
 * 把模板解析结果转成向导使用的债项行。
 * 产品族由 Sheet 决定；具体产品代码由 product_code 列或唯一产品代码决定。
 */
export function loansFromTemplate(parsed, schema, productBySheet = {}) {
  const metaMap = (parsed && parsed.meta && parsed.meta.productBySheet) || {};
  const productMap = new Map(((schema && schema.products) || []).map((product) => [product.code, product]));
  const loans = [];
  const headers = [];
  const columnsByProduct = {};
  const productById = {};
  const bySheet = {};
  const warnings = [];
  (parsed.sheets || []).forEach((sheet) => {
    const productCode = String(productBySheet[sheet.sheet] || metaMap[sheet.sheet] || "").trim();
    const product = productMap.get(productCode) || null;
    if (!product) {
      warnings.push({ sheet: sheet.sheet, message: "工作表没有对应到已选产品，已忽略：" + sheet.sheet });
      return;
    }
    sheet.headers.forEach((header) => {
      if (header && !headers.includes(header)) headers.push(header);
    });
    if (!columnsByProduct[product.code]) columnsByProduct[product.code] = {};
    (sheet.columns || []).forEach((column) => {
      const actualHeader = sheet.headers[Number(column.index) - 1] || column.header;
      if (column.fieldCode && actualHeader) columnsByProduct[product.code][column.fieldCode] = actualHeader;
    });
    const productCodes = product.productCodes || [];
    bySheet[sheet.sheet] = { product: product.code, label: product.label, rows: sheet.rows.length };
    sheet.rows.forEach((row, index) => {
      const values = row.values || {};
      const raw = row.raw || {};
      const explicitCode = text(firstValue(values, ["product_code", "productCode", "PRODUCT_CODE"]))
        || text(raw["产品代码"] || raw["产品编码"] || raw["Product Code"] || raw["PRODUCT_CODE"]);
      const specificCode = explicitCode || (productCodes.length === 1 ? productCodes[0] : "");
      const id = sheet.sheet + "-" + (index + 1);
      const loan = {
        id,
        customer: text(raw["客户编号"] || raw["客户号"] || raw["Customer"] || raw["customer"] || ""),
        name: text(raw["客户名称"] || raw["Customer Name"] || raw["customer_name"] || raw["name"] || ""),
        excelRow: row.excelRow,
        product: product.code,
        productCode: specificCode,
        raw,
        std: values,
        templateValues: values,
        sheet: sheet.sheet
      };
      loans.push(loan);
      productById[id] = product.code;
    });
  });
  return { loans, headers, columnsByProduct, productById, bySheet, warnings };
}

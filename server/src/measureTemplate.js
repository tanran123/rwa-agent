/**
 * 计量向导 V1.1：按产品 Schema 生成 Excel 模板。
 *
 * 模板包含：
 * - 填写说明
 * - 数据目录（产品与数据 Sheet 导航）
 * - 字段清单
 * - 数据标准
 * - 填写示例
 * - 隐藏的数据字典 _DICT（长枚举命名区域）
 * - 隐藏的系统元数据 _SYSTEM_META
 * - 隐藏的列元数据 _COLUMNS
 * - 每个产品一个数据 Sheet（第 1 行中文表头，第 2 行隐藏字段编码，第 3 行起数据）
 */
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function sanitizeSheetName(value, fallback) {
  let text = String(value || fallback || "SHEET").replace(/[\[\]:*?/\\]/g, "_").trim();
  if (!text) text = String(fallback || "SHEET");
  return text.slice(0, 31) || String(fallback || "SHEET");
}

/**
 * 由 Node 统一计算最终 Sheet 名称，保证 productBySheet 与 Python 生成的真实 Sheet 一致。
 * Excel Sheet 名称大小写不敏感，重名时追加 _2、_3。
 */
export function buildSheetPlans(products) {
  const used = new Set();
  const productBySheet = {};
  const planned = (products || []).map((product, index) => {
    const base = sanitizeSheetName(product.code || product.label, "P" + (index + 1));
    let name = base;
    let suffix = 2;
    while (used.has(name.toLowerCase())) {
      const tail = "_" + suffix;
      name = base.slice(0, Math.max(1, 31 - tail.length)) + tail;
      suffix += 1;
    }
    used.add(name.toLowerCase());
    productBySheet[name] = product.code;
    return Object.assign({}, product, { sheetName: name });
  });
  return { products: planned, productBySheet };
}

const TEMPLATE_XLSX = `
import base64, json, re, sys
from io import BytesIO
import openpyxl
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font, PatternFill, Border, Side
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation

payload = json.loads(sys.stdin.read() or "{}")
meta = payload.get("meta") or {}
products = payload.get("products") or []
book = openpyxl.Workbook()
book.remove(book.active)

HEADER_FILL = PatternFill("solid", fgColor="1A5F4A")
HEADER_FONT = Font(bold=True, color="FFFFFF")
REQUIRED_FILL = PatternFill("solid", fgColor="FDE2E2")
SUB_FILL = PatternFill("solid", fgColor="F1F5F9")
THIN = Side(style="thin", color="D9E2EC")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
WRAP = Alignment(wrap_text=True, vertical="top")

def safe_sheet(name, fallback):
    text = str(name or fallback or "SHEET")
    for ch in "[]:*?/\\\\":
        text = text.replace(ch, "_")
    return text[:31] or fallback

def set_width(ws, index, width):
    letter = openpyxl.utils.get_column_letter(index + 1)
    ws.column_dimensions[letter].width = max(8, min(42, width))

def option_text_of(options):
    parts = []
    for item in options or []:
        code = str(item.get("code") or "")
        if not code:
            continue
        label = str(item.get("label") or "")
        parts.append(code + ("（" + label + "）" if label and label != code else ""))
    return "、".join(parts)

MISSING_POLICY_LABELS = {
    "not_applicable": "允许缺失",
    "default": "缺失取默认值",
    "manual_review": "缺失转人工复核",
    "fail": "缺失即阻断"
}

def missing_policy_label(value):
    code = str(value or "")
    return MISSING_POLICY_LABELS.get(code, code)

def product_fields(product, only_template=False):
    fields = list(product.get("templateFields") or product.get("fields") or []) if only_template else list(product.get("fields") or [])
    product_codes = product.get("productCodes") or []
    if len(product_codes) > 1 and not any(str(field.get("fieldCode") or "") == "product_code" for field in fields):
        fields = [{
            "fieldCode": "product_code",
            "fieldName": "产品代码",
            "dataType": "enum",
            "required": True,
            "standardCode": "",
            "options": [{"code": code, "label": code} for code in product_codes],
            "description": "产品族下的具体产品代码",
            "templateEligible": True
        }] + fields
    return fields

def dict_key_for(product, field):
    standard = field.get("dataStandard") or {}
    dictionary = standard.get("dictionary") or field.get("dictionary") or ""
    if dictionary:
        return "D:" + str(dictionary)
    standard_code = field.get("standardCode") or standard.get("standard_code") or ""
    if standard_code:
        return "S:" + str(standard_code)
    return "F:" + str(product.get("code") or "") + ":" + str(field.get("fieldCode") or "")

def defined_name_for(key):
    name = "RWA_DICT_" + re.sub(r"[^A-Za-z0-9_]", "_", str(key).upper())
    name = re.sub(r"_+", "_", name).strip("_")
    if not name or name[0].isdigit():
        name = "RWA_DICT_" + name
    return name[:250]

def add_defined_name(workbook, name, reference):
    defined = DefinedName(name, attr_text=reference)
    names = workbook.defined_names
    if hasattr(names, "add"):
        names.add(defined)
    elif hasattr(names, "append"):
        names.append(defined)
    else:
        names[name] = defined

def sheet_name_for(product, index):
    return safe_sheet(product.get("code") or product.get("label"), "P" + str(index + 1))

# 填写说明
note = book.create_sheet("填写说明")
note["A1"] = "信用风险 RWA 计量数据模板"
note["A1"].font = Font(bold=True, size=16, color="14533E")
note["A2"] = "监管版本"
note["B2"] = meta.get("version") or ""
note["A3"] = "司法管辖区"
note["B3"] = meta.get("jurisdiction") or ""
note["A4"] = "配置快照"
note["B4"] = meta.get("snapshotId") or "未绑定（试算）"
note["A5"] = "模板编号"
note["B5"] = meta.get("templateId") or ""
note["A6"] = "模板指纹"
note["B6"] = meta.get("fingerprint") or ""
note["A7"] = "生成时间"
note["B7"] = meta.get("generatedAt") or ""
note["A9"] = "填写规则"
rules = [
    "1. 每个产品一个数据 Sheet，Sheet 名称对应产品族编码。",
    "2. 数据 Sheet 第 1 行为中文表头，第 2 行为系统字段编码，请勿删除或修改字段编码行。",
    "3. 从第 3 行开始填写数据，不要修改表头文字、列顺序和隐藏的系统 Sheet。",
    "4. 必填字段表头为浅红色；枚举字段提供下拉选项。",
    "5. 默认值字段和常量字段不需要填写，由产品映射提供。",
    "6. 请勿使用宏、公式或合并单元格；服务端只读取单元格缓存值。",
    "7. 修改监管版本、配置快照或产品范围后，请重新下载模板。",
    "8. 每个字段的数据标准编码、名称、值类型、字典和可选值见「字段清单」。",
    "9. 同一数据标准的完整定义见「数据标准」Sheet。",
    "10. 枚举字段请使用下拉选项；手工输入不在可选值范围内的值，导入时会被标记为错误。",
]
for index, line in enumerate(rules):
    cell = note.cell(row=10 + index, column=1, value=line)
    cell.alignment = WRAP
note.column_dimensions["A"].width = 22
note.column_dimensions["B"].width = 70
note.column_dimensions["A"].width = 22

# 数据目录：产品与数据 Sheet 的导航页
catalog = book.create_sheet("数据目录")
catalog_headers = ["产品族", "产品名称", "数据 Sheet", "字段数", "必填字段", "进入模板字段", "录入说明"]
for index, header in enumerate(catalog_headers):
    cell = catalog.cell(row=1, column=index + 1, value=header)
    cell.fill = HEADER_FILL
    cell.font = HEADER_FONT
    cell.alignment = WRAP
    set_width(catalog, index, 18 if index in (0, 1, 2) else 12)
catalog.freeze_panes = "A2"
catalog_row = 2
for product in products:
    all_fields = product_fields(product)
    template_fields = product_fields(product, True)
    required_fields = [field for field in template_fields if field.get("required")]
    values = [
        product.get("code") or "",
        product.get("label") or "",
        product.get("sheetName") or product.get("code") or "",
        len(all_fields),
        len(required_fields),
        len(template_fields),
        "每笔业务一行"
    ]
    for index, value in enumerate(values):
        cell = catalog.cell(row=catalog_row, column=index + 1, value=value)
        cell.alignment = WRAP
        cell.border = BORDER
    catalog_row += 1

# 字段清单
fields_sheet = book.create_sheet("字段清单")
field_headers = ["产品族", "产品名称", "字段编码", "字段名称", "类型", "必填", "数据标准编码", "数据标准名称", "标准值类型", "字典编码", "字典名称", "可选值", "单位", "精度", "小数位", "格式", "缺失策略", "缺失策略说明", "默认值", "输入方式", "进入数据 Sheet", "可人工编辑", "字段说明", "数据标准说明"]
for index, header in enumerate(field_headers):
    cell = fields_sheet.cell(row=1, column=index + 1, value=header)
    cell.fill = HEADER_FILL
    cell.font = HEADER_FONT
    cell.alignment = WRAP
    set_width(fields_sheet, index, 18 if index < 5 else 16)
fields_sheet.freeze_panes = "A2"

row = 2
for product in products:
    for field in product_fields(product):
        standard = field.get("dataStandard") or {}
        options = standard.get("options") or field.get("options") or []
        standard_code = field.get("standardCode") or standard.get("standard_code") or ""
        dictionary_code = standard.get("dictionary") or field.get("dictionary") or ""
        precision = field.get("precision") if field.get("precision") is not None else standard.get("precision")
        scale = field.get("scale") if field.get("scale") is not None else standard.get("scale")
        values = [
            product.get("code") or "",
            product.get("label") or "",
            field.get("fieldCode") or "",
            field.get("fieldName") or "",
            field.get("dataType") or "",
            "是" if field.get("required") else "否",
            standard_code,
            standard.get("label") or "",
            standard.get("value_type") or "",
            dictionary_code,
            field.get("dictionaryName") or "",
            option_text_of(options),
            field.get("unit") or standard.get("unit") or "",
            precision if precision is not None else "",
            scale if scale is not None else "",
            field.get("format") or standard.get("format") or "",
            field.get("missingPolicy") or standard.get("default_missing_policy") or "",
            missing_policy_label(field.get("missingPolicy") or standard.get("default_missing_policy") or ""),
            field.get("defaultValue") if field.get("defaultValue") is not None else "",
            field.get("inputMode") or "",
            "是" if field.get("templateEligible") is not False and field.get("status") != "DISABLED" else "否",
            "是" if field.get("templateEligible") is not False and field.get("status") != "DISABLED" else "否",
            field.get("description") or "",
            standard.get("description") or "",
        ]
        for index, value in enumerate(values):
            cell = fields_sheet.cell(row=row, column=index + 1, value=value)
            cell.alignment = WRAP
            cell.border = BORDER
        row += 1

# 数据标准：按标准编码去重，展示完整定义和引用字段
standards_sheet = book.create_sheet("数据标准")
std_headers = ["数据标准编码", "数据标准名称", "值类型", "字典编码", "字典名称", "可选值", "单位", "精度", "小数位", "格式", "缺失策略", "说明", "引用字段"]
for index, header in enumerate(std_headers):
    cell = standards_sheet.cell(row=1, column=index + 1, value=header)
    cell.fill = HEADER_FILL
    cell.font = HEADER_FONT
    cell.alignment = WRAP
    set_width(standards_sheet, index, 20 if index < 2 else 16)
standards_sheet.freeze_panes = "A2"

std_map = {}
for product in products:
    for field in product_fields(product):
        standard = field.get("dataStandard") or {}
        code = str(field.get("standardCode") or standard.get("standard_code") or "").strip()
        if not code:
            continue
        if code not in std_map:
            precision = field.get("precision") if field.get("precision") is not None else standard.get("precision")
            scale = field.get("scale") if field.get("scale") is not None else standard.get("scale")
            std_map[code] = {
                "code": code,
                "label": standard.get("label") or "",
                "value_type": standard.get("value_type") or "",
                "dictionary": standard.get("dictionary") or field.get("dictionary") or "",
                "dictionary_name": field.get("dictionaryName") or "",
                "options": standard.get("options") or field.get("options") or [],
                "unit": standard.get("unit") or field.get("unit") or "",
                "precision": precision,
                "scale": scale,
                "format": standard.get("format") or field.get("format") or "",
                "missing": standard.get("default_missing_policy") or field.get("missingPolicy") or "",
                "description": standard.get("description") or "",
                "refs": []
            }
        ref = str(product.get("code") or "") + "." + str(field.get("fieldCode") or "")
        if ref not in std_map[code]["refs"]:
            std_map[code]["refs"].append(ref)

std_row = 2
for code in sorted(std_map):
    item = std_map[code]
    values = [
        item["code"], item["label"], item["value_type"], item["dictionary"], item["dictionary_name"],
        option_text_of(item["options"]), item["unit"],
        item["precision"] if item["precision"] is not None else "",
        item["scale"] if item["scale"] is not None else "",
        item["format"], item["missing"], item["description"], "、".join(item["refs"])
    ]
    for index, value in enumerate(values):
        cell = standards_sheet.cell(row=std_row, column=index + 1, value=value)
        cell.alignment = WRAP
        cell.border = BORDER
    std_row += 1

# 系统元数据
meta_sheet = book.create_sheet("_SYSTEM_META")
meta_sheet["A1"] = "key"
meta_sheet["B1"] = "value"
for index, (key, value) in enumerate([
    ("templateId", meta.get("templateId") or ""),
    ("templateFingerprint", meta.get("fingerprint") or ""),
    ("contractVersion", meta.get("contractVersion") or ""),
    ("layoutVersion", meta.get("layoutVersion") or ""),
    ("layoutFingerprint", meta.get("layoutFingerprint") or ""),
    ("schemaFingerprint", meta.get("schemaFingerprint") or ""),
    ("configFingerprint", meta.get("configFingerprint") or ""),
    ("version", meta.get("version") or ""),
    ("jurisdiction", meta.get("jurisdiction") or ""),
    ("snapshotId", meta.get("snapshotId") or ""),
    ("generatedAt", meta.get("generatedAt") or ""),
    ("productBySheet", json.dumps(meta.get("productBySheet") or {}, ensure_ascii=False)),
], start=2):
    meta_sheet.cell(row=index, column=1, value=key)
    meta_sheet.cell(row=index, column=2, value=value)
meta_sheet["A15"] = "meta_json"
meta_sheet["B15"] = json.dumps(meta, ensure_ascii=False)
meta_sheet.sheet_state = "hidden"

# 列元数据
columns_sheet = book.create_sheet("_COLUMNS")
col_headers = ["sheet", "index", "header", "fieldCode", "standardCode", "dataType", "required", "options"]
for index, header in enumerate(col_headers):
    columns_sheet.cell(row=1, column=index + 1, value=header)
columns_sheet.freeze_panes = "A2"
columns_sheet.sheet_state = "hidden"

column_row = 2

# 数据字典：集中存放枚举选项，长列表通过命名区域挂到数据验证
dict_groups = {}
for product in products:
    for field in product_fields(product):
        standard = field.get("dataStandard") or {}
        options = standard.get("options") or field.get("options") or []
        if not options:
            continue
        key = dict_key_for(product, field)
        if key not in dict_groups:
            dict_groups[key] = {
                "key": key,
                "label": field.get("dictionaryName") or standard.get("label") or field.get("fieldName") or key,
                "options": [],
                "seen": set()
            }
        group = dict_groups[key]
        for option in options:
            code = str(option.get("code") or "")
            if not code or code in group["seen"]:
                continue
            group["seen"].add(code)
            group["options"].append({"code": code, "label": str(option.get("label") or "")})

dict_sheet = book.create_sheet("_DICT")
dict_headers = ["字典键", "字典名称", "选项编码", "选项名称"]
for index, header in enumerate(dict_headers):
    cell = dict_sheet.cell(row=1, column=index + 1, value=header)
    cell.fill = HEADER_FILL
    cell.font = HEADER_FONT
    cell.alignment = WRAP
dict_sheet.freeze_panes = "A2"
dict_names = {}
used_dict_names = set()
dict_row = 2
for key in sorted(dict_groups):
    group = dict_groups[key]
    if not group["options"]:
        continue
    start = dict_row
    for option in group["options"]:
        dict_sheet.cell(row=dict_row, column=1, value=key)
        dict_sheet.cell(row=dict_row, column=2, value=group["label"])
        dict_sheet.cell(row=dict_row, column=3, value=option["code"])
        dict_sheet.cell(row=dict_row, column=4, value=option["label"])
        dict_row += 1
    end = dict_row - 1
    name = defined_name_for(key)
    base = name
    suffix = 2
    while name.lower() in used_dict_names:
        tail = "_" + str(suffix)
        name = base[:max(1, 250 - len(tail))] + tail
        suffix += 1
    used_dict_names.add(name.lower())
    dict_names[key] = name
    add_defined_name(book, name, "'_DICT'!$C$" + str(start) + ":$C$" + str(end))
dict_sheet.sheet_state = "hidden"

example = book.create_sheet("填写示例")
example_headers = ["产品族", "字段编码", "字段名称", "类型", "示例值", "说明"]
for index, header in enumerate(example_headers):
    cell = example.cell(row=1, column=index + 1, value=header)
    cell.fill = HEADER_FILL
    cell.font = HEADER_FONT
example_row = 2

for product_index, product in enumerate(products):
    sheet_name = product.get("sheetName") or sheet_name_for(product, product_index)
    ws = book.create_sheet(sheet_name)
    fields = product_fields(product, True)
    for index, field in enumerate(fields):
        header = field.get("fieldName") or field.get("fieldCode") or ("字段" + str(index + 1))
        cell = ws.cell(row=1, column=index + 1, value=header)
        cell.fill = REQUIRED_FILL if field.get("required") else HEADER_FILL
        cell.font = HEADER_FONT if not field.get("required") else Font(bold=True, color="7F1D1D")
        cell.alignment = WRAP
        cell.border = BORDER
        standard = field.get("dataStandard") or {}
        options = standard.get("options") or field.get("options") or []
        option_text = option_text_of(options)
        standard_code = field.get("standardCode") or standard.get("standard_code") or ""
        comment = "字段编码：" + str(field.get("fieldCode") or "")
        comment += "\\n字段名称：" + str(field.get("fieldName") or "")
        comment += "\\n类型：" + str(field.get("dataType") or "")
        if field.get("required"):
            comment += "\\n必填：是"
        if standard_code:
            label = standard.get("label") or ""
            comment += "\\n数据标准：" + standard_code + ("（" + str(label) + "）" if label else "")
        if standard.get("value_type"):
            comment += "\\n标准值类型：" + str(standard.get("value_type"))
        dictionary_code = standard.get("dictionary") or field.get("dictionary") or ""
        if dictionary_code:
            dictionary_name = field.get("dictionaryName") or ""
            comment += "\\n字典：" + str(dictionary_code) + ("（" + str(dictionary_name) + "）" if dictionary_name else "")
        if option_text:
            comment += "\\n可选值：" + option_text
        unit = field.get("unit") or standard.get("unit") or ""
        if unit:
            comment += "\\n单位：" + str(unit)
        precision = field.get("precision") if field.get("precision") is not None else standard.get("precision")
        scale = field.get("scale") if field.get("scale") is not None else standard.get("scale")
        if precision is not None or scale is not None:
            comment += "\\n精度 / 小数位：" + str(precision if precision is not None else "") + " / " + str(scale if scale is not None else "")
        value_format = field.get("format") or standard.get("format") or ""
        if value_format:
            comment += "\\n格式：" + str(value_format)
        missing_policy = field.get("missingPolicy") or standard.get("default_missing_policy") or ""
        if missing_policy:
            comment += "\\n缺失策略：" + str(missing_policy)
        if field.get("description"):
            comment += "\\n字段说明：" + str(field.get("description"))
        if standard.get("description"):
            comment += "\\n数据标准说明：" + str(standard.get("description"))
        cell.comment = Comment(comment, "RWA")
        # 隐藏字段编码行
        code_cell = ws.cell(row=2, column=index + 1, value=field.get("fieldCode") or "")
        code_cell.fill = SUB_FILL
        code_cell.font = Font(color="64748B", size=9)
        set_width(ws, index, max(len(str(header)) * 2.2, 12))
        data_type = field.get("dataType") or ""
        column_letter = openpyxl.utils.get_column_letter(index + 1)
        if data_type == "date":
            ws.column_dimensions[column_letter].number_format = "yyyy-mm-dd"
        elif data_type == "number":
            field_scale = field.get("scale") if field.get("scale") is not None else standard.get("scale")
            try:
                decimals = int(field_scale) if field_scale is not None else 2
            except Exception:
                decimals = 2
            decimals = max(0, min(8, decimals))
            ws.column_dimensions[column_letter].number_format = "0" + ("." + ("0" * decimals) if decimals else "")
        # 列元数据
        columns_sheet.cell(row=column_row, column=1, value=sheet_name)
        columns_sheet.cell(row=column_row, column=2, value=index + 1)
        columns_sheet.cell(row=column_row, column=3, value=header)
        columns_sheet.cell(row=column_row, column=4, value=field.get("fieldCode") or "")
        columns_sheet.cell(row=column_row, column=5, value=field.get("standardCode") or "")
        columns_sheet.cell(row=column_row, column=6, value=field.get("dataType") or "")
        columns_sheet.cell(row=column_row, column=7, value=1 if field.get("required") else 0)
        columns_sheet.cell(row=column_row, column=8, value=json.dumps(options, ensure_ascii=False))
        column_row += 1
        # 数据验证：使用隐藏 _DICT 的命名区域，支持长枚举
        dv_name = dict_names.get(dict_key_for(product, field))
        if dv_name:
            dv = DataValidation(type="list", formula1="=" + dv_name, allow_blank=True)
            dv.error = "请选择模板提供的可选值"
            dv.errorTitle = "值不在数据标准内"
            ws.add_data_validation(dv)
            letter = openpyxl.utils.get_column_letter(index + 1)
            dv.add(letter + "3:" + letter + "5000")
        # 示例
        sample = ""
        if options:
            sample = str(options[0].get("code") or "")
        elif field.get("dataType") == "number":
            sample = "0"
        elif field.get("dataType") == "date":
            sample = "2026-01-01"
        elif field.get("dataType") == "boolean":
            sample = "true"
        example.cell(row=example_row, column=1, value=product.get("label") or product.get("code") or "")
        example.cell(row=example_row, column=2, value=field.get("fieldCode") or "")
        example.cell(row=example_row, column=3, value=header)
        example.cell(row=example_row, column=4, value=field.get("dataType") or "")
        example.cell(row=example_row, column=5, value=sample)
        example.cell(row=example_row, column=6, value=field.get("description") or "")
        example_row += 1
    ws.row_dimensions[2].hidden = True
    ws.freeze_panes = "A3"
    ws.sheet_view.showGridLines = True

out = BytesIO()
book.save(out)
print(json.dumps({"content": base64.b64encode(out.getvalue()).decode("ascii")}, ensure_ascii=False))
`;

export function generateMeasureTemplate(schema) {
  const products = (schema && schema.products) || [];
  if (!products.length) {
    throw Object.assign(new Error("没有可生成模板的产品"), { status: 400 });
  }
  const planned = buildSheetPlans(products);
  const fingerprints = schema.fingerprints || {};
  const payload = {
    meta: {
      templateId: schema.templateId,
      fingerprint: schema.fingerprint,
      contractVersion: schema.contractVersion || fingerprints.contractVersion || "",
      layoutVersion: schema.layoutVersion,
      layoutFingerprint: fingerprints.layoutFingerprint || "",
      schemaFingerprint: fingerprints.schemaFingerprint || "",
      configFingerprint: fingerprints.configFingerprint || "",
      version: schema.version,
      jurisdiction: schema.jurisdiction,
      snapshotId: schema.snapshotId,
      generatedAt: new Date().toISOString().slice(0, 19).replace("T", " "),
      productBySheet: planned.productBySheet
    },
    products: planned.products
  };
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3"), ["-c", TEMPLATE_XLSX], {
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
        reject(Object.assign(new Error("模板生成失败：" + (err || out || "").trim().slice(-300)), { status: 400 }));
        return;
      }
      try {
        const parsed = JSON.parse(out.trim().split("\n").pop());
        if (!parsed || !parsed.content) throw new Error("模板没有生成");
        resolve(Buffer.from(parsed.content, "base64"));
      } catch (parseError) {
        reject(Object.assign(new Error("模板生成结果解析失败"), { status: 400 }));
      }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

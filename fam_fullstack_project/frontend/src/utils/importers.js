import * as XLSX from 'xlsx';

export function parseJsonText(text) {
  return JSON.parse(text);
}

export async function parseFile(file) {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'json') {
    const text = await file.text();
    return JSON.parse(text);
  }
  if (ext === 'xlsx' || ext === 'xls') {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const dataSheet = workbook.Sheets['data'];
    if (dataSheet) {
      const raw = XLSX.utils.sheet_to_json(dataSheet, { raw: false });
      // 支持单格 JSON 模式：A1 写完整 JSON
      if (raw.length === 1 && Object.keys(raw[0]).length === 1) {
        const onlyValue = Object.values(raw[0])[0];
        return JSON.parse(onlyValue);
      }
    }
    throw new Error('Excel 导入模板不符合要求。建议在 data 工作表中放置一段完整 JSON。');
  }
  throw new Error('仅支持 json / xlsx / xls 文件。');
}
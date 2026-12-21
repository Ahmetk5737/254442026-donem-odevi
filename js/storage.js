const KEYS = {
  STUDENTS: 'omr_students_v1',
  ANSWER_KEY: 'omr_answer_key_v1',
  RESULTS: 'omr_results_v1'
};

const DEFAULT_STUDENTS = [
  { no: '234442001', name: 'Halil Arslan' },
  { no: '234442003', name: 'Elif Karaca' },
  { no: '234442006', name: 'Mert Yıldırım' },
  { no: '234442007', name: 'Zeynep Aydın' },
  { no: '234442011', name: 'Kerem Demir' },
  // 6. öğrenci kaydını kendi numaran ve adınla güncelle:
  { no: '000000001', name: 'Ahmet Karaçam' }
];

export function initStudents() {
  const existing = localStorage.getItem(KEYS.STUDENTS);
  if (!existing) {
    localStorage.setItem(KEYS.STUDENTS, JSON.stringify(DEFAULT_STUDENTS));
  }
  return getStudents();
}

export function getStudents() {
  return JSON.parse(localStorage.getItem(KEYS.STUDENTS) || '[]');
}

export function findStudentName(no) {
  const found = getStudents().find((s) => s.no === no);
  return found ? found.name : '';
}

export function saveAnswerKey(answers) {
  localStorage.setItem(KEYS.ANSWER_KEY, JSON.stringify(answers));
}

export function getAnswerKey() {
  const raw = localStorage.getItem(KEYS.ANSWER_KEY);
  return raw ? JSON.parse(raw) : null;
}

export function deleteAnswerKey() {
  localStorage.removeItem(KEYS.ANSWER_KEY);
}

export function getResults() {
  return JSON.parse(localStorage.getItem(KEYS.RESULTS) || '[]');
}

export function saveResult(entry) {
  const list = getResults();
  list.unshift(entry);
  localStorage.setItem(KEYS.RESULTS, JSON.stringify(list));
}

export function clearResultsKeepKey() {
  localStorage.setItem(KEYS.RESULTS, JSON.stringify([]));
}

export function exportResultsCsv() {
  const rows = getResults();
  const header = ['Ogrenci No', 'Ad Soyad', 'Puan', 'Dogru', 'Yanlis', 'Bos', 'Mukerrer'];
  const lines = [header.join(';')];

  for (const r of rows) {
    const line = [
      r.studentNo,
      `"${(r.studentName || 'Sistemde Bulunamadi').replace(/"/g, '""')}"`,
      r.score,
      r.correct,
      r.wrong,
      r.blank,
      r.duplicate
    ].join(';');
    lines.push(line);
  }

  // UTF-8 BOM: Excel ve Türkçe karakterler için şart
  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `optik_sonuclar_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
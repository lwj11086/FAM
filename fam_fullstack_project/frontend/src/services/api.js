const API_BASE = 'http://127.0.0.1:8000';

export async function solveFam(payload) {
  const response = await fetch(`${API_BASE}/api/solve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || '后端求解失败');
  }
  return response.json();
}
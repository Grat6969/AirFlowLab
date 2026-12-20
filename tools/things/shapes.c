// Fast parts of the things library build: normals, a small picture of a shape, and silhouettes.
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
typedef struct { float x, y, z; } v3;
static v3 sub(v3 a, v3 b) { return (v3){a.x - b.x, a.y - b.y, a.z - b.z}; }
static v3 cross(v3 a, v3 b) { return (v3){a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static float dot(v3 a, v3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static v3 nrm(v3 a) { float l = sqrtf(dot(a, a)); if (l < 1e-20f) return (v3){0, 1, 0}; return (v3){a.x / l, a.y / l, a.z / l}; }
static uint64_t mix(uint64_t h) { h ^= h >> 33; h *= 0xff51afd7ed558ccdULL; h ^= h >> 33; h *= 0xc4ceb9fe1a85ec53ULL; h ^= h >> 33; return h; }
// which vertices sit at the same place (within eps): w[v] = first of them
void weld(const float *pos, int n, float eps, int32_t *w) {
  int cap = 16; while (cap < 2 * n) cap *= 2; int32_t *tab = malloc(cap * 4); memset(tab, 255, cap * 4);
  for (int v = 0; v < n; v++) { int64_t a = llroundf(pos[3 * v] / eps), b = llroundf(pos[3 * v + 1] / eps), c = llroundf(pos[3 * v + 2] / eps); uint64_t h = mix((uint64_t)a * 73856093u ^ mix((uint64_t)b * 19349663u ^ mix((uint64_t)c * 83492791u))); int i = h & (cap - 1);
    for (;;) { int q = tab[i]; if (q < 0) { tab[i] = v; w[v] = v; break; } if (llroundf(pos[3 * q] / eps) == a && llroundf(pos[3 * q + 1] / eps) == b && llroundf(pos[3 * q + 2] / eps) == c) { w[v] = q; break; } i = (i + 1) & (cap - 1); } }
  free(tab);
}
// a normal for every corner: smooth, but sharp across real edges (same rule as the app)
void normals(const float *pos, int n, const int32_t *idx, int m, float eps, float *out) {
  int32_t *w = malloc(n * 4); weld(pos, n, eps, w); v3 *acc = calloc(n, sizeof(v3)); const v3 *P = (const v3 *)pos;
  for (int t = 0; t < m; t++) { const int32_t *i = idx + 3 * t; v3 f = cross(sub(P[i[1]], P[i[0]]), sub(P[i[2]], P[i[0]])); for (int e = 0; e < 3; e++) { v3 *a = acc + w[i[e]]; a->x += f.x; a->y += f.y; a->z += f.z; } }
  for (int t = 0; t < m; t++) { const int32_t *i = idx + 3 * t; v3 f = nrm(cross(sub(P[i[1]], P[i[0]]), sub(P[i[2]], P[i[0]]))); for (int e = 0; e < 3; e++) { v3 q = nrm(acc[w[i[e]]]); if (dot(q, f) < 0.6f) q = f; memcpy(out + 9 * t + 3 * e, &q, 12); } }
  free(w); free(acc);
}
// Picture of a shape. vp: 4x4 row-major view-projection, eye: camera. out: float RGBA (premultiplied), W x H, z kept inside.
void draw(const float *pos, const uint8_t *col, const int32_t *idx, int m, const float *nor, const float *vp, const float *eye, int W, int H, float *out) {
  float *zb = malloc(W * H * 4); for (int i = 0; i < W * H; i++) zb[i] = 1e30f; memset(out, 0, W * H * 16); v3 L = nrm((v3){0.45f, 0.85f, 0.65f}), L2 = nrm((v3){-0.7f, 0.25f, 0.35f});
  for (int pass = 0; pass < 2; pass++) for (int t = 0; t < m; t++) {
    const int32_t *i = idx + 3 * t; int glass = (col[4 * i[0] + 3] & 7) == 1; if (glass != pass) continue; float s[3][3], iw[3]; int bad = 0;
    for (int e = 0; e < 3; e++) { const float *p = pos + 3 * i[e]; float q[4]; for (int r = 0; r < 4; r++) q[r] = vp[4 * r] * p[0] + vp[4 * r + 1] * p[1] + vp[4 * r + 2] * p[2] + vp[4 * r + 3]; if (q[3] < 1e-4f) { bad = 1; break; } iw[e] = 1 / q[3]; s[e][0] = (q[0] * iw[e] * 0.5f + 0.5f) * W; s[e][1] = (0.5f - q[1] * iw[e] * 0.5f) * H; s[e][2] = q[2] * iw[e]; } if (bad) continue;
    float A = (s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[1][1] - s[0][1]) * (s[2][0] - s[0][0]); if (fabsf(A) < 1e-9f) continue;
    int x0 = fmaxf(0, floorf(fminf(s[0][0], fminf(s[1][0], s[2][0])))), x1 = fminf(W - 1, ceilf(fmaxf(s[0][0], fmaxf(s[1][0], s[2][0])))), y0 = fmaxf(0, floorf(fminf(s[0][1], fminf(s[1][1], s[2][1])))), y1 = fminf(H - 1, ceilf(fmaxf(s[0][1], fmaxf(s[1][1], s[2][1]))));
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
      float px = x + 0.5f, py = y + 0.5f, b0 = ((s[1][0] - px) * (s[2][1] - py) - (s[1][1] - py) * (s[2][0] - px)) / A, b1 = ((s[2][0] - px) * (s[0][1] - py) - (s[2][1] - py) * (s[0][0] - px)) / A, b2 = 1 - b0 - b1; if (b0 < -1e-5f || b1 < -1e-5f || b2 < -1e-5f) continue;
      float z = b0 * s[0][2] + b1 * s[1][2] + b2 * s[2][2]; int k = y * W + x; if (z >= zb[k]) continue;
      float w0 = b0 * iw[0], w1 = b1 * iw[1], w2 = b2 * iw[2], ws = w0 + w1 + w2; w0 /= ws; w1 /= ws; w2 /= ws; v3 n, p; const v3 *N = (const v3 *)(nor + 9 * t), *P = (const v3 *)pos; n.x = w0 * N[0].x + w1 * N[1].x + w2 * N[2].x; n.y = w0 * N[0].y + w1 * N[1].y + w2 * N[2].y; n.z = w0 * N[0].z + w1 * N[1].z + w2 * N[2].z; n = nrm(n);
      p.x = w0 * P[i[0]].x + w1 * P[i[1]].x + w2 * P[i[2]].x; p.y = w0 * P[i[0]].y + w1 * P[i[1]].y + w2 * P[i[2]].y; p.z = w0 * P[i[0]].z + w1 * P[i[1]].z + w2 * P[i[2]].z; v3 V = nrm((v3){eye[0] - p.x, eye[1] - p.y, eye[2] - p.z}); if (dot(n, V) < 0) n = (v3){-n.x, -n.y, -n.z};
      float c[3]; for (int q = 0; q < 3; q++) { float v = (w0 * col[4 * i[0] + q] + w1 * col[4 * i[1] + q] + w2 * col[4 * i[2] + q]) / 255; c[q] = powf(v, 2.2f); }
      int fin = col[4 * i[0] + 3] & 7; float d = fmaxf(0, dot(n, L)), d2 = fmaxf(0, dot(n, L2)), hemi = 0.5f + 0.5f * n.y, li = 0.30f + 0.22f * hemi + 0.85f * d + 0.16f * d2; v3 h = nrm((v3){L.x + V.x, L.y + V.y, L.z + V.z}); float sp = powf(fmaxf(0, dot(n, h)), fin == 2 ? 24 : 40) * (fin == 2 ? 0.5f : fin == 1 ? 0.6f : 0.06f);
      if (fin == 3) { li = 1.15f; sp = 0; } float a = glass ? 0.34f : 1; float *o = out + 4 * k; for (int q = 0; q < 3; q++) o[q] = (c[q] * li + sp) * a + o[q] * (1 - a); o[3] = a + o[3] * (1 - a); if (!glass) zb[k] = z;
    } }
  free(zb);
}

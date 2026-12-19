// Threads, openings and totals around flow_cpu.ispc.
#include <math.h>
#include <string.h>
#include <stdint.h>
typedef struct { int nx, ny, nz, n; float tau0, smag, buoy, tRef, alpha0, invPrt, uMax, sc, hK, velScale, tMin, tMax, fixT, fixS; uint32_t tick; float stir; float slip; } Params;
extern void fluid_rows(Params *, float *, float *, uint32_t *, float *, float *, float *, float *, uint32_t *, int, int);
extern void body_force(Params *, float *, uint32_t *, float *, float *, float *, uint32_t *, uint32_t *, int, int, double *);
extern void scalar_rows(Params *, float *, float *, float *, float *, uint32_t *, float *, float *, int, int);
extern void weave(float *, float *, float *, int); extern void weave4(float *, float *, int);
static const int C[19][3] = {{0,0,0},{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1},{1,1,0},{-1,-1,0},{1,-1,0},{-1,1,0},{1,0,1},{-1,0,-1},{1,0,-1},{-1,0,1},{0,1,1},{0,-1,-1},{0,1,-1},{0,-1,1}};
static float w(int q) { return q == 0 ? 1.f/3 : q < 7 ? 1.f/18 : 1.f/36; }
static int opp(int q) { return q == 0 ? 0 : (q % 2 ? q + 1 : q - 1); }
#define KIND(c) (((c) >> 18) & 3u)
#define KIND7(c) (((c) >> 18) & 7u)
static uint32_t hash(uint32_t x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }

int prep(uint32_t *cells, int nx, int ny, int nz, int *special) { // link bits, and the list of cells that aren't plain air or solid
  int sy = nx, sz = nx * ny, n = sz * nz, m = 0;
  for (int i = 0; i < n; i++) { uint32_t fl = cells[i] & 0xffec0000u; if (KIND(fl) == 1) continue; if (KIND(fl) != 0) { special[m++] = i; continue; } }
#pragma omp parallel for schedule(static)
  for (int i = 0; i < n; i++) { uint32_t fl = cells[i] & 0xffec0000u; if (KIND(fl) != 0) continue; uint32_t b = 0;
    for (int q = 1; q < 19; q++) { uint32_t k = KIND7(cells[i - C[q][0] - C[q][1] * sy - C[q][2] * sz]); int shut = (k & 3) == 1; if (!shut && q > 6) { int o[3] = {C[q][0], C[q][1] * sy, C[q][2] * sz}; shut = 1; for (int a = 0; a < 3; a++) if (o[a] && KIND(cells[i - o[a]]) != 1) shut = 0; } if (shut) b |= 1u << (q - 1); else if (k == 7) b |= (1u << (q - 1)) | 0x100000u; } cells[i] = fl | b; }
  return m;
}
static void ends(Params *P, float *fin, float *fout, uint32_t *cells, float *mats, float *vel, float *prs, int *sp, int m) {
  int n = P->n;
#pragma omp parallel for schedule(static)
  for (int s = 0; s < m; s++) { int i = sp[s]; uint32_t fl = cells[i]; float *a = mats + ((fl >> 21) & 1023u) * 16; int nb = i + (int)a[3];
    if (KIND7(fl) == 7) { for (int c = 0; c < 3; c++) vel[c * n + i] = vel[c * n + nb]; vel[3 * n + i] = 0; prs[i] = 0; continue; }
    float h[19], rn = 0, jn[3] = {0, 0, 0}; for (int q = 0; q < 19; q++) { h[q] = fin[(size_t)q * n + nb]; rn += h[q]; for (int c = 0; c < 3; c++) jn[c] += h[q] * C[q][c]; }
    float un[3], u[3], r = rn; for (int c = 0; c < 3; c++) { un[c] = jn[c] / (1 + rn); u[c] = a[c]; }
    const float cs = 0.577350269f;
    if (KIND(fl) == 3) { float um = sqrtf(un[0]*un[0]+un[1]*un[1]+un[2]*un[2]), k = um > P->uMax ? P->uMax / um : 1; for (int c = 0; c < 3; c++) u[c] = un[c] * k; r = 0.97f * rn; }
    else if (a[7] > 0) { int x = i % P->nx, y = (i / P->nx) % P->ny, z = i / (P->nx * P->ny); uint32_t g = hash((x >> 1) + 211u * (y >> 1) + 49297u * (z >> 1) + 7919u * P->tick); float l = sqrtf(u[0]*u[0]+u[1]*u[1]+u[2]*u[2]) * a[7]; u[0] += l * ((g & 1023u) / 511.5f - 1); u[1] += l * (((g >> 10) & 1023u) / 511.5f - 1); u[2] += l * (((g >> 20) & 1023u) / 511.5f - 1); }
    else { float B = sqrtf(u[0]*u[0]+u[1]*u[1]+u[2]*u[2]), iB = 1 / fmaxf(B, 1e-9f), A = (un[0]*u[0]+un[1]*u[1]+un[2]*u[2]) * iB - cs * rn, v = 0.5f * (B + A) * iB; for (int c = 0; c < 3; c++) u[c] *= v; r = (B - A) / (2 * cs); }
    float uu = u[0]*u[0]+u[1]*u[1]+u[2]*u[2], nn = un[0]*un[0]+un[1]*un[1]+un[2]*un[2];
    for (int q = 0; q < 19; q++) { float cu = C[q][0]*u[0]+C[q][1]*u[1]+C[q][2]*u[2], cn = C[q][0]*un[0]+C[q][1]*un[1]+C[q][2]*un[2]; fout[(size_t)q * n + i] = w(q) * (r + (1 + r) * (3*cu + 4.5f*cu*cu - 1.5f*uu)) + h[q] - w(q) * (rn + (1 + rn) * (3*cn + 4.5f*cn*cn - 1.5f*nn)); }
    for (int c = 0; c < 3; c++) vel[c * n + i] = u[c]; vel[3 * n + i] = 0; prs[i] = r; }
}
static void endsT(Params *P, float *Ti, float *Si, float *To, float *So, uint32_t *cells, float *mats, float *vel, int *sp, int m) {
  int n = P->n;
#pragma omp parallel for schedule(static)
  for (int s = 0; s < m; s++) { int i = sp[s]; uint32_t fl = cells[i]; float *a = mats + ((fl >> 21) & 1023u) * 16; int nb = i + (int)a[3]; float T = a[4], S = a[5];
    if (KIND(fl) == 2) { if (a[6] > 0.5f) { T = Ti[nb]; S = Si[nb]; } } else if (vel[i] * a[0] + vel[n + i] * a[1] + vel[2 * n + i] * a[2] >= 0) { T = Ti[nb]; S = Si[nb]; } To[i] = T; So[i] = S; }
}
// state[0] = population buffer, [1] = scalar buffer, [2] = steps done
void run(Params *P, float *f0, float *f1, float *T0, float *S0, float *T1, float *S1, float *vel, float *prs, uint32_t *cells, float *mats, uint32_t *nrm, int *sp, int m, int *state, int steps, int every) {
  float *F[2] = {f0, f1}, *T[2] = {T0, T1}, *S[2] = {S0, S1}; int nz = P->nz, B = 4;
  for (int k = 0; k < steps; k++) { int a = state[0], b = state[1];
#pragma omp parallel for schedule(dynamic)
    for (int z = 1; z < nz - 1; z += B) fluid_rows(P, F[a], F[1 - a], cells, mats, T[b], vel, prs, nrm, z, z + B < nz - 1 ? z + B : nz - 1);
    ends(P, F[a], F[1 - a], cells, mats, vel, prs, sp, m); state[0] ^= 1; state[2]++;
    if (state[2] % every == 0) {
#pragma omp parallel for schedule(dynamic)
      for (int z = 1; z < nz - 1; z += B) scalar_rows(P, T[b], S[b], T[1 - b], S[1 - b], cells, mats, vel, z, z + B < nz - 1 ? z + B : nz - 1);
      endsT(P, T[b], S[b], T[1 - b], S[1 - b], cells, mats, vel, sp, m); state[1] ^= 1; } }
}
void init(Params *P, float *f, float *vel) { int n = P->n; // populations for a given velocity field (third-order equilibrium through one regularized pass is close enough: second order)
#pragma omp parallel for schedule(static)
  for (int i = 0; i < n; i++) { float u[3] = {vel[i], vel[n + i], vel[2 * n + i]}, uu = u[0]*u[0]+u[1]*u[1]+u[2]*u[2]; for (int q = 0; q < 19; q++) { float cu = C[q][0]*u[0]+C[q][1]*u[1]+C[q][2]*u[2]; f[(size_t)q * n + i] = w(q) * (3*cu + 4.5f*cu*cu - 1.5f*uu); } }
}
void totals(Params *P, float *T, float *S, float *vel, uint32_t *cells, double *out) { int nx = P->nx, ny = P->ny, n = P->n, st[3] = {1, nx, nx * ny}; double a = 0, b = 0, c = 0, d = 0, e = 0, g = 0, h = 0;
#pragma omp parallel for schedule(static) reduction(+:a,b,c,d,e,g,h)
  for (int i = 0; i < n; i++) { if (KIND(cells[i]) != 0) continue; float th = T[i] - P->tRef, dv = 0; for (int k = 0; k < 3; k++) { uint32_t ku = KIND(cells[i + st[k]]), kd = KIND(cells[i - st[k]]); float v0 = vel[(size_t)k * n + i], u = vel[(size_t)k * n + i + st[k]], w = vel[(size_t)k * n + i - st[k]]; if (ku != 1) dv += ku == 2 ? u : 0.5f * (v0 + u); if (kd != 1) dv -= kd == 2 ? w : 0.5f * (v0 + w); }
    a += th; b += S[i]; c += 1; d += vel[i]*vel[i] + vel[n+i]*vel[n+i] + vel[2*n+i]*vel[2*n+i]; e += fabsf(th); g += th * dv; h += S[i] * dv; }
  out[0] = a; out[1] = b; out[2] = c; out[3] = d; out[4] = e; out[5] = g; out[6] = h; }
void force(Params *P, float *f, uint32_t *cells, float *mats, float *vel, float *prs, uint32_t *nrm, uint32_t *list, int from, int to, double *out) { body_force(P, f, cells, mats, vel, prs, nrm, list, from, to, out); }

// CPU twin of web/js/studio/flow.js for testing: the same equations, written a
// second time, so the graphics-card version can be checked against it and long
// accuracy runs don't need a graphics card.
struct Params {
    int nx, ny, nz, n;
    float tau0, smag, buoy, tRef;
    float alpha0, invPrt, uMax, sc;
    float hK, velScale, tMin, tMax;
    float fixT, fixS; unsigned int tick; float stir;
    float slip;
};
#define FLUID 0
#define SOLID 1
#define OPENBIT 0x100000u
#define KIND(c) (((c) >> 18) & 3u)

static inline unsigned int hash(unsigned int a) { unsigned int x = a; x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
static inline float<3> lean(int x, int y, int z, int s, uniform unsigned int tick) {
    unsigned int h = hash((unsigned int)(x >> s) + 211u * (unsigned int)(y >> s) + 49297u * (unsigned int)(z >> s) + 7919u * tick);
    float<3> r = { (float)(h & 1023u) / 511.5f - 1, (float)((h >> 10) & 1023u) / 511.5f - 1, (float)((h >> 20) & 1023u) / 511.5f - 1 }; return r;
}


// ---- loads and walls, shared by the air pass and the force reading
#define LOAD(q, o, off) float h##q = ((fl >> (q - 1)) & 1u) != 0 ? fin[o * n + i] : fin[q * n + i - (off)];
#define LOADS float h0 = fin[i]; \
    LOAD(1, 2, 1) LOAD(2, 1, -1) LOAD(3, 4, sy) LOAD(4, 3, -sy) LOAD(5, 6, sz) LOAD(6, 5, -sz) \
    LOAD(7, 8, 1 + sy) LOAD(8, 7, -1 - sy) LOAD(9, 10, 1 - sy) LOAD(10, 9, -1 + sy) \
    LOAD(11, 12, 1 + sz) LOAD(12, 11, -1 - sz) LOAD(13, 14, 1 - sz) LOAD(14, 13, -1 + sz) \
    LOAD(15, 16, sy + sz) LOAD(16, 15, -sy - sz) LOAD(17, 18, sy - sz) LOAD(18, 17, -sy + sz)
#define WA 0.055555555f
#define WD 0.027777778f
#define ALL(M) M(1, 2, 1, 0, 0, WA) M(2, 1, -1, 0, 0, WA) M(3, 4, 0, 1, 0, WA) M(4, 3, 0, -1, 0, WA) M(5, 6, 0, 0, 1, WA) M(6, 5, 0, 0, -1, WA) \
    M(7, 8, 1, 1, 0, WD) M(8, 7, -1, -1, 0, WD) M(9, 10, 1, -1, 0, WD) M(10, 9, -1, 1, 0, WD) M(11, 12, 1, 0, 1, WD) M(12, 11, -1, 0, -1, WD) \
    M(13, 14, 1, 0, -1, WD) M(14, 13, -1, 0, 1, WD) M(15, 16, 0, 1, 1, WD) M(16, 15, 0, -1, -1, WD) M(17, 18, 0, 1, -1, WD) M(18, 17, 0, -1, 1, WD)
#define ON(q) (((fl >> ((q) - 1)) & 1u) != 0)
#define NRM(q, o, cx, cy, cz, w) if (ON(q)) { nX += w * (cx); nY += w * (cy); nZ += w * (cz); }
#define FAC(q, cx, cy, cz) if (ON(q)) { fX += cx; fY += cy; fZ += cz; }
#define FACES FAC(1, 1, 0, 0) FAC(2, -1, 0, 0) FAC(3, 0, 1, 0) FAC(4, 0, -1, 0) FAC(5, 0, 0, 1) FAC(6, 0, 0, -1)
#define SUM(q, o, cx, cy, cz, w) if (ON(q)) { float ce = (cx) * ex + (cy) * ey + (cz) * ez; B += (2 * h##q - 6 * w * ((cx) * wx + (cy) * wy + (cz) * wz)) * ce; K += 6 * w * ce * ce; }
#define SLP(q, o, cx, cy, cz, w) if (ON(q)) h##q += 6 * w * s * ((cx) * ex + (cy) * ey + (cz) * ez);
// curved wall: where the true surface cuts the link (ql), and the population that comes back from there
#define CUT(q, o, cx, cy, cz, w) float a##q = h##q, l##q = 0; if (ON(q)) { float cn = (cx) * nX + (cy) * nY + (cz) * nZ; l##q = cn > 0.05f ? clamp(dw_ / cn, 0.0f, 1.0f) : 0.5f; float cu = (cx) * ux_ + (cy) * uy_ + (cz) * uz_; \
    float hi = ON(o) ? h##q : h##o; a##q = (hi + w * (3 * cu - 4.5f * cu * cu + uu_) + l##q * fin[q * n + i]) / (1 + l##q); }
#define SUMC(q, o, cx, cy, cz, w) if (ON(q)) { float ce = (cx) * ex + (cy) * ey + (cz) * ez; B += (a##q + h##q - 2 * w * r_) * ce; K += 3 * w * ce * ce / (1 + l##q); }
#define SETC(q, o, cx, cy, cz, w) if (ON(q)) { float ce = s * ((cx) * ex + (cy) * ey + (cz) * ez); h##q = a##q + w * (3 * ce + 4.5f * ce * ce - 1.5f * s * s) / (1 + l##q); }
#define STRESS(m) ((m) < 69.7f * nu_ ? 2 * nu_ * (m) : pow(7.2f * pow(nu_, 1.142857f) + 0.13769f * pow(nu_, 0.142857f) * (m), 1.75f))
#define WALLS if ((fl >> 31) != 0 && (fl & OPENBIT) == 0 && P->slip > 0) { \
    float nX = 0, nY = 0, nZ = 0, fX = 0, fY = 0, fZ = 0; float nu_ = (P->tau0 - 0.5f) / 3; FACES \
    if (nrm[i] != 0) { \
        unsigned int c_ = nrm[i]; nX = (float)((int)(c_ << 24) >> 24); nY = (float)((int)(c_ << 16) >> 24); nZ = (float)((int)(c_ << 8) >> 24); float il = rsqrt(max(nX * nX + nY * nY + nZ * nZ, 1.0f)); nX *= il; nY *= il; nZ *= il; float dw_ = (float)(c_ >> 24) / 128.0f; \
        float ux_ = vx[i], uy_ = vy[i], uz_ = vz[i], r_ = prs[i]; float uu_ = 1.5f * (ux_ * ux_ + uy_ * uy_ + uz_ * uz_), un = ux_ * nX + uy_ * nY + uz_ * nZ; float ex = ux_ - un * nX, ey = uy_ - un * nY, ez = uz_ - un * nZ; float m = sqrt(ex * ex + ey * ey + ez * ez); \
        float im = 1 / max(m, 1e-7f); ex *= im; ey *= im; ez *= im; ALL(CUT) float B = 0, K = 0; ALL(SUMC) \
        float s = clamp((-STRESS(m) * max(fX * nX + fY * nY + fZ * nZ, 0.0f) - B) / max(K, 1e-6f), 0.0f, 1.5f * m) * P->slip; if (K < 1e-4f) s = m; ALL(SETC) \
    } else { \
        ALL(NRM) float l2 = nX * nX + nY * nY + nZ * nZ; \
        if (l2 > 1e-5f) { \
            float il = rsqrt(l2); nX *= il; nY *= il; nZ *= il; float ex = vx[i] - wx, ey = vy[i] - wy, ez = vz[i] - wz; float un = ex * nX + ey * nY + ez * nZ; ex -= un * nX; ey -= un * nY; ez -= un * nZ; \
            float m = sqrt(ex * ex + ey * ey + ez * ez); \
            if (m > 1e-7f) { float im = 1 / m; ex *= im; ey *= im; ez *= im; float B = 0, K = 0; ALL(SUM) \
                float s = clamp((-STRESS(m) * sqrt(fX * fX + fY * fY + fZ * fZ) - B) / max(K, 1e-6f), -m, 2 * m) * P->slip; ALL(SLP) } } } }

export void fluid_rows(uniform Params * uniform P, uniform float fin[], uniform float fout[], uniform unsigned int cells[], uniform float mats[],
                       uniform float sT[], uniform float vel[], uniform float prs[], uniform unsigned int nrm[], uniform int z0, uniform int z1) {
    uniform int nx = P->nx, ny = P->ny, n = P->n, sy = P->nx, sz = P->nx * P->ny;
    uniform float *uniform vx = vel, *uniform vy = vel + n, *uniform vz = vel + 2 * n, *uniform vn = vel + 3 * n;
    for (uniform int z = z0; z < z1; z++) for (uniform int y = 1; y < ny - 1; y++) {
        uniform int row = nx * (y + ny * z);
        foreach (x = 1 ... nx - 1) {
            int i = row + x; unsigned int fl = cells[i];
            if (KIND(fl) == FLUID) {
                LOADS
                if ((fl & OPENBIT) != 0) {
                    float ux = vx[i], uy = vy[i], uz = vz[i]; float uu = 1.5f * (ux * ux + uy * uy + uz * uz);
#define OPN(q, cx, cy, cz, w) if (((fl >> (q - 1)) & 1u) != 0) { int j = i - (cx) - (cy) * sy - (cz) * sz; unsigned int cj = cells[j]; if (((cj >> 18) & 7u) == 7u) { \
    int k = ((cj >> 21) & 1023u) * 16; float cu = (cx) * ux + (cy) * uy + (cz) * uz; float un = ux * mats[k] + uy * mats[k + 1] + uz * mats[k + 2]; \
    float r0 = mats[k + 6] * ((float)(y - (cy)) - mats[k + 7]) - (un < 0 ? uu : 0); h##q = 2 * w * (r0 + (1 + r0) * (4.5f * cu * cu - uu)) - h##q; } }
                    const uniform float a = 1.0f / 18, d = 1.0f / 36;
                    OPN(1, 1, 0, 0, a) OPN(2, -1, 0, 0, a) OPN(3, 0, 1, 0, a) OPN(4, 0, -1, 0, a) OPN(5, 0, 0, 1, a) OPN(6, 0, 0, -1, a)
                    OPN(7, 1, 1, 0, d) OPN(8, -1, -1, 0, d) OPN(9, 1, -1, 0, d) OPN(10, -1, 1, 0, d) OPN(11, 1, 0, 1, d) OPN(12, -1, 0, -1, d) OPN(13, 1, 0, -1, d) OPN(14, -1, 0, 1, d)
                    OPN(15, 0, 1, 1, d) OPN(16, 0, -1, -1, d) OPN(17, 0, 1, -1, d) OPN(18, 0, -1, 1, d)
                }
                int mi = ((fl >> 21) & 1023u) * 16; float dx = 0, dy = 0, dz = 0, dw = 0, relax = 0, poro = 0, wx = 0, wy = 0, wz = 0, spg = 0;
                if (mi != 0) {
                    dx = mats[mi]; dy = mats[mi + 1]; dz = mats[mi + 2]; dw = mats[mi + 3]; relax = mats[mi + 4]; poro = mats[mi + 5]; wx = mats[mi + 12]; wy = mats[mi + 13]; wz = mats[mi + 14]; spg = mats[mi + 15];
                    if (wx != 0 || wy != 0 || wz != 0) {
#define WAL(q, e, w) if (((fl >> (q - 1)) & 1u) != 0) h##q += 6 * w * (e)
                        const uniform float a = 1.0f / 18, d = 1.0f / 36;
                        WAL(1, wx, a); WAL(2, -wx, a); WAL(3, wy, a); WAL(4, -wy, a); WAL(5, wz, a); WAL(6, -wz, a); WAL(7, wx + wy, d); WAL(8, -wx - wy, d); WAL(9, wx - wy, d); WAL(10, wy - wx, d);
                        WAL(11, wx + wz, d); WAL(12, -wx - wz, d); WAL(13, wx - wz, d); WAL(14, wz - wx, d); WAL(15, wy + wz, d); WAL(16, -wy - wz, d); WAL(17, wy - wz, d); WAL(18, wz - wy, d);
                    }
                }
                WALLS
                float s1 = h1 + h2, d1 = h1 - h2, s3 = h3 + h4, d3 = h3 - h4, s5 = h5 + h6, d5 = h5 - h6, s7 = h7 + h8, d7 = h7 - h8, s9 = h9 + h10, d9 = h9 - h10, s11 = h11 + h12, d11 = h11 - h12, s13 = h13 + h14, d13 = h13 - h14, s15 = h15 + h16, d15 = h15 - h16, s17 = h17 + h18, d17 = h17 - h18;
                float r = h0 + s1 + s3 + s5 + s7 + s9 + s11 + s13 + s15 + s17;
                float mx = d1 + d7 + d9 + d11 + d13, my = d3 + d7 - d9 + d15 + d17, mz = d5 + d11 - d13 + d15 - d17;
                float sxx = s1 + s7 + s9 + s11 + s13, syy = s3 + s7 + s9 + s15 + s17, szz = s5 + s11 + s13 + s15 + s17, sxy = s7 - s9, sxz = s11 - s13, syz = s15 - s17;
                if (!(abs(r) < 0.6f)) { r = 0; mx = 0; my = 0; mz = 0; sxx = 0; syy = 0; szz = 0; sxy = 0; sxz = 0; syz = 0; }
                float rho = 1 + r, T = sT[i]; float Fx = 0, Fy = rho * P->buoy * (T - P->tRef) / (T + 273.15f), Fz = 0, px = 0, py = 0, pz = 0;
                if (dw != 0 || relax != 0) { float un = (mx * dx + my * dy + mz * dz) / rho; float e = rho * relax * (dw - un); px = e * dx; py = e * dy; pz = e * dz; }
                if (abs(T - P->tRef) > 0.2f || relax != 0) { float<3> l = lean(x, y, z, 2, P->tick); float p = 0.4f * sqrt(px * px + py * py + pz * pz); float e = abs(Fy) + p; Fx += e * P->stir * l.x; Fz += e * P->stir * l.z; Fy += p * P->stir * l.y; }
                Fx += px; Fy += py; Fz += pz;
                float ux = (mx + 0.5f * Fx) / rho, uy = (my + 0.5f * Fy) / rho, uz = (mz + 0.5f * Fz) / rho;
                if (poro > 0) { float k = 2 / (1 + sqrt(1 + poro * sqrt(ux * ux + uy * uy + uz * uz))); float ax = ux * k, ay = uy * k, az = uz * k; Fx += 2 * rho * (ax - ux); Fy += 2 * rho * (ay - uy); Fz += 2 * rho * (az - uz); ux = ax; uy = ay; uz = az; }
                float um = sqrt(ux * ux + uy * uy + uz * uz); if (um > P->uMax) { float k = P->uMax / um; ux *= k; uy *= k; uz *= k; }
                float jx = rho * ux, jy = rho * uy, jz = rho * uz;
                float pxx = sxx - r / 3 - jx * ux + ux * Fx, pyy = syy - r / 3 - jy * uy + uy * Fy, pzz = szz - r / 3 - jz * uz + uz * Fz;
                float pxy = sxy - jx * uy + 0.5f * (ux * Fy + uy * Fx), pxz = sxz - jx * uz + 0.5f * (ux * Fz + uz * Fx), pyz = syz - jy * uz + 0.5f * (uy * Fz + uz * Fy);
                float tr = (pxx + pyy + pzz) / 3; pxx -= tr; pyy -= tr; pzz -= tr; // squeezing (sound) is damped fully, shear as usual
                float Q = sqrt(pxx * pxx + pyy * pyy + pzz * pzz + 2 * (pxy * pxy + pxz * pxz + pyz * pyz)), t0 = P->tau0 + 3 * spg; float tau = 0.5f * (t0 + sqrt(t0 * t0 + P->smag * Q / rho)); float om = 1 - 1 / tau, fo = 1 - 0.5f / tau;
                pxx *= om; pyy *= om; pzz *= om; pxy *= om; pxz *= om; pyz *= om;
                float gt = (ux * Fx + uy * Fy + uz * Fz) / 3; float axx = jx * ux + pxx + 2 * fo * (ux * Fx - gt) + gt, ayy = jy * uy + pyy + 2 * fo * (uy * Fy - gt) + gt, azz = jz * uz + pzz + 2 * fo * (uz * Fz - gt) + gt;
                float oxy = jx * uy + pxy + fo * (ux * Fy + uy * Fx), oxz = jx * uz + pxz + fo * (ux * Fz + uz * Fx), oyz = jy * uz + pyz + fo * (uy * Fz + uz * Fy);
                float bxxy = jx * ux * uy + 2 * ux * pxy + uy * pxx, bxyy = jx * uy * uy + 2 * uy * pxy + ux * pyy, bxxz = jx * ux * uz + 2 * ux * pxz + uz * pxx, bxzz = jx * uz * uz + 2 * uz * pxz + ux * pzz, byyz = jy * uy * uz + 2 * uy * pyz + uz * pyy, byzz = jy * uz * uz + 2 * uz * pyz + uy * pzz;
                float gx = jx + 0.5f * Fx, gy = jy + 0.5f * Fy, gz = jz + 0.5f * Fz, e = r - 1.5f * (axx + ayy + azz), E, O; const uniform float wa = 1.0f / 18, wd = 1.0f / 36;
                fout[i] = e / 3;
#define OUT(q, EE, OO, w) E = w * (EE); O = w * (OO); fout[q * n + i] = E + O; fout[(q + 1) * n + i] = E - O
                OUT(1, e + 4.5f * axx, 3 * gx - 9 * (bxyy + bxzz), wa); OUT(3, e + 4.5f * ayy, 3 * gy - 9 * (bxxy + byzz), wa); OUT(5, e + 4.5f * azz, 3 * gz - 9 * (bxxz + byyz), wa);
                OUT(7, e + 4.5f * (axx + ayy + 2 * oxy), 3 * (gx + gy) + 9 * (bxxy + bxyy), wd); OUT(9, e + 4.5f * (axx + ayy - 2 * oxy), 3 * (gx - gy) + 9 * (bxyy - bxxy), wd);
                OUT(11, e + 4.5f * (axx + azz + 2 * oxz), 3 * (gx + gz) + 9 * (bxxz + bxzz), wd); OUT(13, e + 4.5f * (axx + azz - 2 * oxz), 3 * (gx - gz) + 9 * (bxzz - bxxz), wd);
                OUT(15, e + 4.5f * (ayy + azz + 2 * oyz), 3 * (gy + gz) + 9 * (byyz + byzz), wd); OUT(17, e + 4.5f * (ayy + azz - 2 * oyz), 3 * (gy - gz) + 9 * (byzz - byyz), wd);
                vx[i] = ux; vy[i] = uy; vz[i] = uz; vn[i] = (tau - P->tau0) / 3; prs[i] = r;
            }
        }
    }
}

static inline float mc(float a, float b) { float s = 0.5f * ((a > 0 ? 1.0f : (a < 0 ? -1.0f : 0.0f)) + (b > 0 ? 1.0f : (b < 0 ? -1.0f : 0.0f))); return s * min(0.5f * abs(a + b), 2 * min(abs(a), abs(b))); }

export void scalar_rows(uniform Params * uniform P, uniform float Tin[], uniform float Sin[], uniform float Tout[], uniform float Sout[], uniform unsigned int cells[], uniform float mats[], uniform float vel[], uniform int z0, uniform int z1) {
    uniform int nx = P->nx, ny = P->ny, n = P->n; uniform int st[3] = { 1, P->nx, P->nx * P->ny };
    for (uniform int z = z0; z < z1; z++) for (uniform int y = 1; y < ny - 1; y++) {
        uniform int row = nx * (y + ny * z);
        foreach (x = 1 ... nx - 1) {
            int i = row + x; unsigned int fl = cells[i];
            if (KIND(fl) == FLUID) {
                float T = Tin[i], S = Sin[i], nut = vel[3 * n + i], spd = sqrt(vel[i] * vel[i] + vel[n + i] * vel[n + i] + vel[2 * n + i] * vel[2 * n + i]) * P->velScale, dT = 0, dS = 0, qT = 0, qS = 0, div = 0;
                for (uniform int a = 0; a < 3; a++) for (uniform int sg = -1; sg <= 1; sg += 2) {
                    uniform int d = sg * st[a]; unsigned int cj = cells[i + d];
                    if (KIND(cj) == SOLID) {
                        int ms = ((cj >> 21) & 1023u) * 16;
                        if (ms != 0) { float q = mats[ms + 2]; if (mats[ms] == 1) { float e = mats[ms + 1] - T, f = 6 * pow(spd + 1e-6f, 0.8f); float h = pow(3.375f * abs(e) + f * f * f, 1.0f / 3); q = min(P->hK * h, 0.3f) * e; } qT += q; qS += mats[ms + 3]; }
                    } else {
                        float Tj = Tin[i + d], Sj = Sin[i + d], uf = sg * (KIND(cj) == 2 ? vel[a * n + i + d] : 0.5f * (vel[a * n + i] + vel[a * n + i + d])) * P->sc; float cf = 0.5f * (1 - abs(uf)), Tf, Sf; div += uf;
                        if (uf >= 0) { float Tb = T, Sb = S; if (KIND(cells[i - d]) != SOLID) { Tb = Tin[i - d]; Sb = Sin[i - d]; } Tf = T + cf * mc(T - Tb, Tj - T); Sf = S + cf * mc(S - Sb, Sj - S); }
                        else { float Tb = Tj, Sb = Sj; if (KIND(cj) == FLUID) { if (KIND(cells[i + 2 * d]) != SOLID) { Tb = Tin[i + 2 * d]; Sb = Sin[i + 2 * d]; } } Tf = Tj - cf * mc(Tj - T, Tb - Tj); Sf = Sj - cf * mc(Sj - S, Sb - Sj); }
                        float al = KIND(cj) == 2 ? 0.0f : min((P->alpha0 + P->invPrt * 0.5f * (nut + vel[3 * n + i + d])) * P->sc, 0.12f);
                        dT -= uf * (Tf - P->tRef) + al * (T - Tj); dS -= uf * Sf + al * (S - Sj);
                    }
                }
                float th = T - P->tRef; float Tn = T + dT + th * div + qT - P->fixT * abs(th), Sn = S + dS + S * div + qS - P->fixS * abs(S); int mi = ((fl >> 21) & 1023u) * 16;
                if (mi != 0) { Tn += mats[mi + 6] * P->sc; Sn += mats[mi + 7] * P->sc; Tn += clamp(mats[mi + 9] * P->sc, 0, 1) * (mats[mi + 8] - Tn); Sn += clamp(mats[mi + 11] * P->sc, 0, 1) * (mats[mi + 10] - Sn); }
                Tout[i] = clamp(Tn, P->tMin, P->tMax); Sout[i] = max(Sn, 0.0f);
            }
        }
    }
}
export void weave(uniform float a[], uniform float b[], uniform float out[], uniform int n) { foreach (i = 0 ... n) { out[2 * i] = a[i]; out[2 * i + 1] = b[i]; } }
export void weave4(uniform float v[], uniform float out[], uniform int n) { foreach (i = 0 ... n) { out[4 * i] = v[i]; out[4 * i + 1] = v[n + i]; out[4 * i + 2] = v[2 * n + i]; out[4 * i + 3] = v[3 * n + i]; } }

// force on a body: what its links take from the air, with the same loads and walls as above
export void body_force(uniform Params * uniform P, uniform float fin[], uniform unsigned int cells[], uniform float mats[], uniform float vel[], uniform float prs[], uniform unsigned int nrm[], uniform unsigned int list[], uniform int from, uniform int to, uniform double out[]) {
    uniform int n = P->n, sy = P->nx, sz = P->nx * P->ny; uniform float *uniform vx = vel, *uniform vy = vel + n, *uniform vz = vel + 2 * n; double X = 0, Y = 0, Z = 0;
    foreach (e = from ... to) {
        unsigned int b = list[2 * e + 1]; if (b != 0) { int i = list[2 * e]; unsigned int fl = cells[i]; float wx = 0, wy = 0, wz = 0; int mi = ((fl >> 21) & 1023u) * 16; if (mi != 0) { wx = mats[mi + 12]; wy = mats[mi + 13]; wz = mats[mi + 14]; }
            LOADS
#define OUTG(q, o, cx, cy, cz, w) float was##q = h##q; if (ON(q)) h##q += 6 * w * ((cx) * wx + (cy) * wy + (cz) * wz);
            ALL(OUTG) WALLS
#define TAKE(q, o, cx, cy, cz, w) if (((b >> ((q) - 1)) & 1u) != 0) { double g = h##q + was##q; X -= g * (cx); Y -= g * (cy); Z -= g * (cz); }
            ALL(TAKE) }
    }
    out[0] = reduce_add(X); out[1] = reduce_add(Y); out[2] = reduce_add(Z);
}

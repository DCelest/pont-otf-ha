// Étape 8 : ce que l'image et la pile doivent garantir (lot 14, AA et AB). Lecture de fichiers, sans Docker.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const RACINE = path.join(import.meta.dirname, '..');
const lire = (f: string) => readFileSync(path.join(RACINE, f), 'utf8');
const lignes = (f: string) => lire(f).split(/\r?\n/).filter((l) => l && !l.startsWith('#'));

describe('image', () => {
  it('.dockerignore est une liste blanche : jamais .env, prive/, config réelle, donnees/, .git', () => {
    expect(lignes('.dockerignore')).toEqual([
      '*', '!package.json', '!package-lock.json', '!LICENSE', '!NOTICE', '!src', '!exemples', '!config', 'config/*', '!config/*.exemple.yaml',
      '!docs', 'docs/*', '!docs/ha', 'docs/ha/*', '!docs/ha/*.exemple.yaml',
    ]);
  });

  it('Node épinglé par empreinte, utilisateur non root, commande = la boucle', () => {
    const docker = lire('Dockerfile');
    const bases = docker.match(/^FROM .*/gm) ?? [];
    expect(bases).toHaveLength(2);
    for (const b of bases) expect(b).toMatch(/^FROM node:26\.\d+\.\d+-alpine@sha256:[0-9a-f]{64}/);
    expect(docker).toMatch(/^USER node$/m);
    expect(docker).toContain('TZ=Europe/Paris');
    expect(docker).toContain('CMD ["node", "src/index.ts", "--surveiller"]');
    expect(docker).not.toMatch(/^COPY \. /m);
  });
});

describe('compose.yaml', () => {
  const c = parse(lire('compose.yaml'));
  const pont = c.services.pont;

  it('pile et conteneur pont-otf-ha, prod imposée, aucun port, 128 Mo, pilote de journaux du NAS', () => {
    expect([c.name, pont.container_name, pont.restart, pont.mem_limit, pont.env_file]).toEqual(['pont-otf-ha', 'pont-otf-ha', 'unless-stopped', '128m', '.env']);
    expect(pont.environment.PONT_ENV).toBe('prod');
    // Container Manager n'affiche que son propre pilote (lot 15, BB).
    for (const s of Object.values<Record<string, unknown>>(c.services)) expect(s).not.toHaveProperty('logging');
    for (const s of Object.values<Record<string, unknown>>(c.services)) expect(s).not.toHaveProperty('ports');
    expect(pont.volumes).toEqual(['./donnees:/app/donnees', './config:/app/config:ro']);
    expect([pont.read_only, pont.cap_drop, pont.user]).toEqual([true, ['ALL'], undefined]);
    expect(c.services.droits.network_mode).toBe('none');
  });
});

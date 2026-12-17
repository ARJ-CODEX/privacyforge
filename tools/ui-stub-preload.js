'use strict';
/* PrivacyForge overflow-audit stub by A.R.J: hostile long labels, paths,
   and oversized numbers so layout can be audited without system access. */
const { contextBridge } = require('electron');
const LONG = 'averylongunbrokenlabelthatmustneveroverflowitsframe0123456789abcdef';
const PATH = '/home/user/' + LONG + '/nested/' + LONG + '/file-name-that-is-very-long.tar.gz';
const HOSTILE = '<script>alert(1)</script>';
const item = (id, category, extra = {}) => ({
  id, category, label: LONG, detail: 'Detail ' + LONG + ' ' + HOSTILE, path: PATH,
  risk: 'high', action: 'Delete ' + LONG, bytes: 123456789012, files: 123456789, ...extra,
});
contextBridge.exposeInMainWorld('privacyForge', {
  reportExitState: () => {},
  audit: async () => ({
    scanId: 'stub', score: 100, band: 'Needs review ' + LONG,
    scannedAt: new Date().toISOString(), user: LONG, hostname: LONG + '-workstation',
    engine: 'rust-' + LONG,
    summary: { recentCount: 123456789, rememberRecent: true,
      trashCount: 987654321, trashBytes: 123456789012345, historyLines: 1234567890,
      thumbnailFiles: 987654321, thumbnailBytes: 98765432109876,
      browserCacheBytes: 12345678901234, browserLocations: 12345,
      autostartEnabled: 1234, autostartTotal: 5678, permissionIssues: 123456 },
    items: [
      item('a', 'recent'), item('b', 'trash'), item('c', 'thumbnails'),
      item('d', 'history'), item('e', 'browser-cache'),
      item('f', 'permissions', { risk: 'medium' }),
      item('g', 'settings', { risk: 'low', bytes: 0, files: 0 }),
    ],
    recentPreview: [
      { path: PATH, visited: '2026-12-17T04:00:00Z', apps: [LONG, HOSTILE] },
      { path: '/home/user/Documents/' + LONG + '.pdf', visited: '2026-12-16T04:00:00Z',
        apps: ['mock-app'] },
    ],
  }),
  plan: async () => ({ planId: 'stub', count: 123456, bytes: 98765432109876,
    preview: [{ action: 'Delete', label: LONG, path: PATH, risk: 'high',
      bytes: 123456789012 }] }),
  execute: async () => ({ freed: 123456789, results: [] }),
  autostart: async () => [
    { name: LONG, comment: 'Comment ' + LONG + ' ' + HOSTILE,
      exec: PATH + ' --flag=' + LONG, scope: 'user-' + LONG, enabled: true, file: PATH },
    { name: 'Mock App', comment: '', exec: '/usr/bin/mock', scope: 'system',
      enabled: false, file: '/etc/xdg/autostart/mock.desktop' },
  ],
  autostartToggle: async () => ({}),
  permissions: async () => [
    { label: LONG, path: PATH, modeString: 'drwxrwxrwx', octal: 0o777, risk: 'high',
      flags: ['world-readable-' + LONG, 'group-writable', HOSTILE],
      needsFix: true, recommended: 0o700 },
    { label: 'SSH folder', path: '/home/user/.ssh', modeString: 'drwx------',
      octal: 0o700, risk: 'low', flags: [], needsFix: false, recommended: 0o700 },
  ],
  settings: async () => ({}),
  metadataPick: async () => ({
    canceled: false, token: 'stub', name: LONG + '.jpg', path: PATH,
    bytes: 12345678901, kind: 'jpeg-' + LONG, entryCount: 123456, valid: true,
    strippable: true,
    findings: [
      { type: 'EXIF-' + LONG, detail: 'GPS and camera detail ' + LONG + ' ' + HOSTILE,
        bytes: 1234567, kept: false },
      { type: 'ICC profile', detail: 'Color profile (kept)', bytes: 98765, kept: true },
    ],
  }),
  metadataStrip: async () => ({ canceled: false, saved: PATH + '.clean.jpg',
    removed: [LONG], bytesBefore: 12345678901, bytesAfter: 12345678000, remaining: [] }),
  entitlement: async () => ({ tier: 'free-' + LONG, note: 'Note ' + LONG + ' ' + LONG }),
  openHome: async () => {},
});

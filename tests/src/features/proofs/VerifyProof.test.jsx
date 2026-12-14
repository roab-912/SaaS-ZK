// @vitest-environment jsdom
import React from 'react';
import { test, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Verify } from '../../../../src/features/proofs/VerifyProof.jsx';
import { proofFixture } from '../../../helpers/proof.mjs';
import { royaltyFixture } from '../../../helpers/royalties.mjs';
import { royaltyDraftFromLot } from '../../../../shared/royalties.mjs';
import { prepareRoyaltyDraft } from '../../../../zk/noir/royalties-runtime.mjs';
import { contextField, buildProofEnvelope } from '../../../../shared/proof.mjs';
import { circuitHash } from '../../../../shared/circuit-model.mjs';
import { vatHex } from '../../../../shared/vat.mjs';
import { compileForEngine, launchProof } from '../../../../src/lib/zk-client.js';
vi.mock('../../../../src/lib/zk-client.js', () => ({
  compileForEngine: vi.fn(async () => ({})),
  launchProof: vi.fn(() => ({ promise: Promise.resolve({ valid: true }), cancel: vi.fn() })),
}));
test('verifier displays actual statement and checks requested fingerprint before proving', async () => {
  const envelope = await proofFixture(),
    notify = vi.fn();
  render(<Verify initial={envelope} notify={notify} />);
  expect(screen.getByRole('heading', { name: 'Fichier chargé' })).toBeVisible();
  expect(screen.getByLabelText('Nom du fichier chargé')).toHaveTextContent(
    envelope.circuit.name + '.preuve.clair',
  );
  expect(screen.queryByText('Déposez votre preuve ici')).toBeNull();
  expect(screen.getByText('21/09/2008')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Vérifier la preuve', exact: true }));
  expect(await screen.findByText('Preuve valide')).toBeVisible();
  expect(compileForEngine).toHaveBeenCalledWith(envelope.circuit, envelope.engine);
  await userEvent.type(screen.getByPlaceholderText(/SHA-256/), '0'.repeat(64));
  await userEvent.click(screen.getByRole('button', { name: 'Vérifier la preuve', exact: true }));
  expect(await screen.findByText('Preuve invalide', { exact: true })).toBeVisible();
  expect(launchProof).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('empreinte'), true);
});

test('replacing a preloaded proof shows the imported filename and clears it after an invalid import', async () => {
  const envelope = await proofFixture();
  render(<Verify initial={envelope} notify={vi.fn()} />);
  const file = new File([JSON.stringify(envelope)], 'justificatif-recu.preuve.clair', {
    type: 'application/json',
  });
  file.text = async () => JSON.stringify(envelope);
  await userEvent.upload(screen.getByLabelText('Fichier de preuve'), file);
  expect(await screen.findByLabelText('Nom du fichier chargé')).toHaveTextContent(file.name);
  fireEvent.change(screen.getByLabelText('Fichier de preuve'), { target: { files: [] } });
  expect(screen.getByLabelText('Nom du fichier chargé')).toHaveTextContent(file.name);
  expect(screen.getByRole('button', { name: 'Vérifier la preuve', exact: true })).toBeEnabled();
  const invalid = new File(['bad'], 'bad.clair', { type: 'application/json' });
  invalid.text = async () => 'bad';
  await userEvent.upload(screen.getByLabelText('Fichier de preuve'), invalid);
  expect(screen.queryByLabelText('Nom du fichier chargé')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Déposez votre preuve ici' })).toBeVisible();
});
test('invalid imports never enter the worker', async () => {
  const notify = vi.fn();
  render(<Verify initial={null} notify={notify} />);
  expect(screen.getByLabelText('Fichier de preuve')).toHaveAttribute('accept', '.clair');
  const file = new File(['bad'], 'bad.clair', { type: 'application/json' });
  file.text = async () => '{bad';
  await userEvent.upload(screen.getByLabelText('Fichier de preuve'), file);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('valide'), true);
  expect(screen.getByRole('button', { name: 'Vérifier la preuve', exact: true })).toBeDisabled();
});

test('printing renders only the public report during print and then removes it', async () => {
  const envelope = await proofFixture();
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    const report = screen.getByRole('article', { name: 'Rapport public de vérification' });
    expect(report).toHaveTextContent('21/09/2008');
    expect(report).not.toHaveTextContent('AAAA');
  });
  render(<Verify initial={envelope} notify={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Imprimer le rapport public' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Vérifier la preuve', exact: true }));
  await screen.findByText('Preuve valide');
  expect(screen.queryByRole('article')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Imprimer le rapport public' }));
  expect(print).toHaveBeenCalledOnce();
  expect(screen.queryByRole('article')).toBeNull();
  print.mockRestore();
});

test('royalty verifier can require the independent request context hash', async () => {
  vi.clearAllMocks();
  const { fixture, envelope } = await royaltyEnvelope();
  const notify = vi.fn();
  render(<Verify initial={envelope} notify={notify} />);
  await userEvent.click(screen.getByText('Vérifier une règle précise (avancé)'));
  const context = screen.getByPlaceholderText('Empreinte communiquée dans la demande de contrôle');
  await userEvent.type(context, 'b'.repeat(64));
  await userEvent.click(screen.getByRole('button', { name: 'Vérifier la preuve', exact: true }));
  expect(await screen.findByText('Preuve invalide', { exact: true })).toBeVisible();
  expect(compileForEngine).not.toHaveBeenCalled();

  await userEvent.clear(context);
  await userEvent.type(context, fixture.circuit.royalties.requestContextHash);
  await userEvent.click(screen.getByRole('button', { name: 'Vérifier la preuve', exact: true }));
  expect(await screen.findByText('Preuve valide')).toBeVisible();
  expect(compileForEngine).toHaveBeenCalledWith(envelope.circuit, envelope.engine);
});

async function royaltyEnvelope() {
  const fixture = await royaltyFixture();
  const commitment = await prepareRoyaltyDraft(royaltyDraftFromLot(fixture.lot));
  const hash = await circuitHash(fixture.circuit);
  const envelope = buildProofEnvelope({
    engine: fixture.circuit.engine,
    circuit: fixture.circuit,
    circuitHash: hash,
    proof: 'AAAA',
    royaltyManifest: null,
    publicInputs: [
      contextField(hash),
      '0x1',
      ...Object.values(fixture.values).map(vatHex),
      commitment.commitment,
      commitment.companyHash,
    ],
  });

  return { fixture, envelope };
}
test('a reference file is independent, an invalid import blocks verification and print keeps the comparison', async () => {
  const { envelope } = await royaltyEnvelope();
  render(<Verify initial={envelope} notify={vi.fn()} />);
  const submit = screen.getByRole('button', { name: 'Vérifier la preuve', exact: true });
  async function load(value) {
    const ref = new File([JSON.stringify(value)], 'demande.clair');
    ref.text = async () => JSON.stringify(value);
    await userEvent.upload(screen.getByLabelText('Référence de la demande'), ref);
  }
  await userEvent.click(submit);
  expect(await screen.findByText(/Concordance non évaluée/)).toBeVisible();
  await load({ format: 'clair-expected/1', requestContextHash: 'c'.repeat(64), jwk: {} });
  expect(await screen.findByRole('alert')).toHaveTextContent('Référence invalide');
  expect(submit).toBeDisabled();
  expect(screen.queryByText('Preuve valide')).toBeNull();
  await userEvent.click(screen.getByText('Retirer la référence'));
  await load({ format: 'clair-expected/1', requestContextHash: 'c'.repeat(64) });
  await userEvent.click(submit);
  expect(await screen.findByText('Résultat non validé pour ce contrôle')).toBeVisible();
  expect(screen.getByText('Calcul vérifié')).toBeVisible();
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    const report = screen.getByRole('article');
    expect(report).toHaveTextContent('300');
    expect(report).toHaveTextContent('ne correspond pas à la demande attendue');
    expect(report).not.toHaveTextContent('inv-1');
    expect(report).not.toHaveTextContent('AAAA');
  });
  await userEvent.click(screen.getByRole('button', { name: 'Imprimer le rapport public' }));
  expect(print).toHaveBeenCalledOnce();
});
test('newer rule versions are distinguished from malformed proof files', async () => {
  const notify = vi.fn();
  render(<Verify notify={notify} />);
  const f = new File(['{}'], 'next.clair');
  f.text = async () => JSON.stringify({ format: 'clair-proof/200', circuit: {} });
  fireEvent.change(screen.getByLabelText('Fichier de preuve'), { target: { files: [f] } });
  expect(await screen.findByText(/Version de preuve/)).toBeVisible();
  expect(notify).toHaveBeenCalledWith(expect.stringMatching(/Actualisez/), true);
});

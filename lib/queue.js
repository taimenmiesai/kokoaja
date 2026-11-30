'use strict';

// Claude ilman API-avainta: kokoaja jättää tekstitehtävän jonoon, ja ajastettu
// Claude Code -ajo (Claude-tilauksella) hakee sen rajapinnasta, kirjoittaa vastauksen
// ja palauttaa sen. Vastaus tarkistetaan samalla skeemalla kuin API-tilassa.

const z = require('zod/v4');

class WaitingForClaude extends Error {
  constructor(task) {
    super('Odottaa Claude-ajoa');
    this.waiting = true;
    this.task = task;
  }
}

function createQueueClaude() {
  /**
   * Palauttaa valmiin vastauksen, jos Claude-ajo on jo vastannut. Muuten luo tehtävän
   * kampanjaan ja keskeyttää ketjun, kunnes vastaus tulee.
   */
  function generate({ system, prompt, schema, effort = 'medium', key, campaign }) {
    if (!key || !campaign) throw new Error('Jonotilassa tarvitaan tehtävän avain ja kampanja.');
    campaign.tasks = campaign.tasks || {};
    const t = campaign.tasks[key];
    if (t && t.status === 'answered') return schema.parse(t.output);
    const task = {
      id: `${campaign.id}.${key}`,
      key,
      status: 'open',
      effort,
      system,
      prompt,
      schema: z.toJSONSchema(schema),
      createdAt: new Date().toISOString(),
    };
    campaign.tasks[key] = task;
    throw new WaitingForClaude(task);
  }

  return { generate, mode: 'queue', model: 'Claude Code (tilaus)' };
}

/** Lyhyt, luettava kuvaus skeemavirheistä Claude-ajolle. */
function describeIssues(err) {
  return (err.issues || []).slice(0, 20).map((i) => `${i.path.join('.') || '(juuri)'}: ${i.message}`);
}

module.exports = { createQueueClaude, WaitingForClaude, describeIssues };

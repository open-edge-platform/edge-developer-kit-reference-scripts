// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { CalibrationParameter } from './contracts';

const DEFAULT_FRICTION = ['1', '0.005', '0.0001'];

function format(value: number): string {
  return String(Number(value.toPrecision(6)));
}

function named(document: Document, tags: readonly string[], name: string): Element {
  const matches = tags.flatMap((tag) =>
    [...document.getElementsByTagName(tag)].filter(
      (element) => element.getAttribute('name') === name,
    ),
  );
  if (matches.length !== 1) {
    throw new Error(
      `'${name}' must name exactly one ${tags.join(' or ')} in the scene (found ${matches.length}).`,
    );
  }
  return matches[0];
}

function actuator(document: Document, name: string): Element {
  const matches = [...document.getElementsByTagName('actuator')].flatMap((group) =>
    [...group.children].filter((element) => element.getAttribute('name') === name),
  );
  if (matches.length !== 1) {
    throw new Error(`'${name}' must name exactly one actuator (found ${matches.length}).`);
  }
  return matches[0];
}

function setNumber(
  element: Element,
  attribute: string,
  index: number,
  value: number,
  fill: string,
) {
  const values = (element.getAttribute(attribute) ?? '').trim().split(/\s+/).filter(Boolean);
  while (values.length <= index) values.push(fill);
  values[index] = format(value);
  element.setAttribute(attribute, values.join(' '));
}

/**
 * Writes tuned physics values (from calibrate_physics) into the MJCF: joint damping, armature, and
 * frictionloss; position-servo kp and kv; geom sliding friction; and a body's full inertial.
 */
export function applyCalibration(xml: string, parameters: readonly CalibrationParameter[]): string {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.getElementsByTagName('parsererror').length) {
    throw new Error('The scene MJCF could not be parsed.');
  }
  for (const parameter of parameters) {
    const { target, name, field, value } = parameter;
    if (target === 'joint') {
      if (!['damping', 'armature', 'frictionloss'].includes(field)) {
        throw new Error(`Joints take damping, armature, or frictionloss, not ${field}.`);
      }
      named(document, ['joint'], name).setAttribute(field, format(value));
    } else if (target === 'actuator') {
      if (field !== 'kp' && field !== 'kv')
        throw new Error(`Actuators take kp or kv, not ${field}.`);
      const element = actuator(document, name);
      if (element.tagName === 'position') {
        element.setAttribute(field, format(value));
      } else if (element.tagName === 'general') {
        if (field === 'kp') {
          setNumber(element, 'gainprm', 0, value, '0');
          setNumber(element, 'biasprm', 1, -value, '0');
        } else {
          setNumber(element, 'biasprm', 2, -value, '0');
        }
      } else {
        throw new Error(
          `Actuator '${name}' is a ${element.tagName}; only position servos are tuned.`,
        );
      }
    } else if (target === 'geom') {
      if (field !== 'friction') throw new Error(`Geoms take friction, not ${field}.`);
      const element = named(document, ['geom'], name);
      const current = (element.getAttribute('friction') ?? '').trim().split(/\s+/).filter(Boolean);
      const friction = [
        format(value),
        ...DEFAULT_FRICTION.slice(1).map((d, i) => current[i + 1] ?? d),
      ];
      element.setAttribute('friction', friction.join(' '));
    } else {
      if (field !== 'mass') throw new Error(`Bodies take mass, not ${field}.`);
      if (!parameter.inertial) {
        throw new Error(`Give the inertial calibrate_physics returned for body '${name}'.`);
      }
      const body = named(document, ['body'], name);
      let inertial = [...body.children].find((child) => child.tagName === 'inertial');
      if (!inertial) {
        inertial = document.createElementNS(body.namespaceURI, 'inertial');
        body.insertBefore(inertial, body.firstElementChild);
      }
      inertial.removeAttribute('fullinertia');
      const { pos, quat, mass, diaginertia } = parameter.inertial;
      inertial.setAttribute('pos', pos.map(format).join(' '));
      inertial.setAttribute('quat', quat.map(format).join(' '));
      inertial.setAttribute('mass', format(mass));
      inertial.setAttribute('diaginertia', diaginertia.map(format).join(' '));
    }
  }
  return new XMLSerializer().serializeToString(document);
}

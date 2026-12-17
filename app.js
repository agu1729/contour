"use strict";

const EYE_HEIGHT = 1.5;
const FLAG_SIDE = 0.3;
const FLAG_CLEARANCE = 0.5;
const VIEW_STEP_METRES = .5;
const ROUND_COUNT = 5;
const MAX_BEARING_TANGENT = .22;
const CALIBRATION_HALF_ANGLE = Math.PI / 180;
const CONTOUR_INTERVAL = 1;
const ANSWERS = ["A", "B", "C", "D", "E", "F", "Z"];
const ZERO_INDEX = ANSWERS.indexOf("Z");
const MIN_OPTION_HEIGHT_GAP = 1;
const MIN_ZERO_HEIGHT_GAP = .5;
const MIN_GROUND_GAP = 4;
const MIN_SLOPE_MIDPOINT = .75;
const MAX_FLAG_ALTITUDE = 10;
const MAX_MATCH_DISTANCE = 20;
const MIN_TARGET_DISTANCE = 12;
const MAX_TARGET_DISTANCE = 100;
const TARGET_VERTICAL_TANGENT = .12;

function groundPosition(depth, bearingTangent) {
  return { depth, lateral: depth * bearingTangent };
}

function terrainAltitude(terrain, { lateral, depth }) {
  return terrain.originAltitude + terrain.lateralGrade * lateral + terrain.depthGrade * depth;
}

const scene = document.querySelector("#scene");
const viewport = document.querySelector("#scene-viewport");
const zoomSlider = document.querySelector("#zoom-slider");
const zoomInput = document.querySelector("#zoom-percent");
const viewpointStatus = document.querySelector("#viewpoint-status");
const resetViewpoint = document.querySelector("#reset-viewpoint");
const terrainCanvas = document.querySelector("#terrain-canvas");
const terrainContext = terrainCanvas.getContext("2d");
const contourCanvas = document.querySelector("#contour-canvas");
const contourContext = contourCanvas.getContext("2d");
const contourToggle = document.querySelector("#toggle-contours");
const angleToggle = document.querySelector("#toggle-angles");
const canvas = document.querySelector("#field-canvas");
const context = canvas.getContext("2d");
const angleScale = document.querySelector("#angle-scale");
const angleTicks = document.querySelector("#angle-ticks");
const calibrationWindow = document.querySelector("#calibration-window");
const flagRail = document.querySelector("#flag-rail");
const markers = document.querySelector("#flag-labels");
const targetMarker = document.querySelector("#target-marker");
const fieldHeading = document.querySelector("#field-heading");
const progressLabel = document.querySelector("#progress-label");
const progressSteps = document.querySelector("#progress-steps");
const exercise = document.querySelector("#exercise");
const choices = document.querySelector("#choices");
const feedback = document.querySelector("#feedback");
const submitAnswer = document.querySelector("#submit-answer");
const submitLabel = document.querySelector("#submit-label");
const summary = document.querySelector("#summary");
const summaryTitle = document.querySelector("#summary-title");
const summaryScore = document.querySelector("#summary-score");
const help = document.querySelector("#help-dialog");

let rounds;
let roundIndex;
let selectedChoice;
let results;
let terrainFrame;
let zoomPercent = Number(zoomSlider.value);
let zoomFrame = null;
let viewpointSteps = 0;

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled;
}

function makeBearings() {
  // Lay out the target and cluster on opposite sides in a shared orientation.
  const direction = Math.random() < .5 ? -1 : 1;
  const target = -.22 + Math.random() * .09;
  const center = .08 + Math.random() * .076;
  const spacing = .008 + Math.random() * .008;
  const choices = Array.from({ length: ZERO_INDEX }, (_, index) =>
    center + (index - (ZERO_INDEX - 1) / 2) * spacing + .003 * (Math.random() - .5));
  const patchLeft = choices[0] - .023;
  const patchRight = choices.at(-1) + .023;
  return { direction, target, choices, patchLeft, patchRight };
}

function bearingCircle(position, bearing, radius) {
  const depthPerMetre = 1 / Math.hypot(1, bearing);
  const along = (position.depth + position.lateral * bearing) * depthPerMetre;
  const across = (position.lateral - position.depth * bearing) * depthPerMetre;
  if (Math.abs(across) >= radius) return null;
  const halfChord = Math.sqrt(radius ** 2 - across ** 2);
  return [along - halfChord, along + halfChord];
}

function makeTerrain(startingDepth, optionBearings) {
  const sunAzimuth = Math.random() * 2 * Math.PI;
  const sunElevation = .48 + Math.random() * .52;
  const sunHorizontal = Math.cos(sunElevation);
  const terrain = {
    lateralGrade: .09 * (Math.random() - .5),
    depthGrade: .174 + Math.random() * .022,
    originAltitude: 0,
    phase: Math.random() * 2 * Math.PI,
    sunDirection: [Math.sin(sunAzimuth) * sunHorizontal, Math.sin(sunElevation), Math.cos(sunAzimuth) * sunHorizontal],
  };
  const positions = [];
  let altitude = terrainAltitude(terrain, groundPosition(startingDepth, optionBearings[0]));
  for (const [index, bearing] of optionBearings.entries()) {
    if (index > 0) altitude += MIN_OPTION_HEIGHT_GAP + .001 + Math.random() * .075;
    let depth = planeContourDepth(terrain, altitude, bearing);
    for (const previous of positions) {
      const interval = bearingCircle(previous, bearing, MIN_GROUND_GAP + 1e-9);
      if (interval) depth = Math.max(depth, interval[1] / Math.hypot(1, bearing));
    }
    const position = groundPosition(depth, bearing);
    positions.push(position);
    altitude = terrainAltitude(terrain, position);
  }

  const near = positions.reduce((a, b) => a.depth <= b.depth ? a : b);
  const far = positions.reduce((a, b) => a.depth >= b.depth ? a : b);
  terrain.nearDepth = near.depth - 1;
  terrain.farDepth = far.depth + 1;
  const midpointAltitude = (terrainAltitude(terrain, positions[0]) + terrainAltitude(terrain, positions.at(-1))) / 2;
  terrain.originAltitude = -midpointAltitude;
  return { terrain, positions };
}

function zeroAltitude(flags, heightFraction) {
  const altitudes = flags.map(flag => flag.altitude);
  const firstStep = Math.floor((Math.min(...altitudes) - .6) * 20);
  const lastStep = Math.min(MAX_FLAG_ALTITUDE * 20, Math.ceil((Math.max(...altitudes) + .6) * 20));
  const available = Array.from({ length: lastStep - firstStep + 1 }, (_, step) => (firstStep + step) / 20)
    .filter(candidate => altitudes.every(altitude => Math.abs(altitude - candidate) >= MIN_ZERO_HEIGHT_GAP));
  return available[Math.min(available.length - 1, Math.floor(heightFraction * available.length))];
}

function slopeMidpointBounds(terrain, positions, altitudes, zeroAnswer) {
  let lowestMidpoint = MIN_SLOPE_MIDPOINT;
  let highestMidpoint = EYE_HEIGHT - .1 - terrain.originAltitude;
  const altitudeLimit = MAX_FLAG_ALTITUDE - (zeroAnswer ? .6 : 1e-9);
  for (const [index, { depth }] of positions.entries()) {
    const heightInView = depth * TARGET_VERTICAL_TANGENT;
    const lowestVisible = EYE_HEIGHT - heightInView;
    const highestVisible = EYE_HEIGHT + heightInView - FLAG_CLEARANCE - FLAG_SIDE;
    lowestMidpoint = Math.max(lowestMidpoint, lowestVisible - altitudes[index]);
    highestMidpoint = Math.min(highestMidpoint, Math.min(altitudeLimit, highestVisible) - altitudes[index]);
  }
  return [lowestMidpoint, highestMidpoint];
}

function targetGroundPosition(altitude, bearing, match, distanceFraction) {
  const distancePerDepth = Math.hypot(1, bearing);
  const verticalReach = Math.max(EYE_HEIGHT - altitude, altitude + FLAG_CLEARANCE + FLAG_SIDE - EYE_HEIGHT);
  let nearest = Math.max(MIN_TARGET_DISTANCE, distancePerDepth * verticalReach / TARGET_VERTICAL_TANGENT);
  let farthest = MAX_TARGET_DISTANCE;
  if (match) {
    // Intersect the target bearing with the allowed circle around the matching pole.
    const [start, end] = bearingCircle(match, bearing, MAX_MATCH_DISTANCE - 1e-9);
    nearest = Math.max(nearest, start);
    farthest = Math.min(farthest, end);
  }
  const distance = nearest + distanceFraction * (farthest - nearest);
  return groundPosition(distance / distancePerDepth, bearing);
}

function makeRound(zeroAnswer, heightFraction, distanceFraction) {
  const { choices: optionBearings, ...bearings } = makeBearings();
  const startingDepth = 21 + Math.floor(Math.random() * 4) + Math.round(31 * heightFraction ** 1.6);
  const orderedBearings = shuffle(optionBearings).map(bearing => bearings.direction * bearing);
  const { terrain, positions } = makeTerrain(startingDepth, orderedBearings);
  const altitudes = positions.map(position => terrainAltitude(terrain, position));
  const [lowestMidpoint, highestMidpoint] = slopeMidpointBounds(terrain, positions, altitudes, zeroAnswer);
  let midpoint = lowestMidpoint + heightFraction * (highestMidpoint - lowestMidpoint);
  let matchIndex;
  if (!zeroAnswer) {
    const lowestTarget = altitudes[0] + lowestMidpoint;
    const highestTarget = altitudes.at(-1) + highestMidpoint;
    const desiredAltitude = Math.min(highestTarget, lowestTarget + heightFraction * (highestTarget - lowestTarget));

    // Choose a flag that reaches the desired altitude within the allowed terrain shift.
    const candidates = altitudes.map((altitude, index) => ({ altitude, index }))
      .filter(({ altitude }) => desiredAltitude >= altitude + lowestMidpoint && desiredAltitude <= altitude + highestMidpoint);
    const match = candidates[Math.floor(Math.random() * candidates.length)];
    midpoint = desiredAltitude - match.altitude;
    matchIndex = match.index;
  }
  terrain.originAltitude += midpoint;
  const flags = positions
    .map(position => ({ ...position, altitude: terrainAltitude(terrain, position) }));
  const targetAltitude = zeroAnswer ? zeroAltitude(flags, heightFraction) : flags[matchIndex].altitude;

  const contourFlag = zeroAnswer ? null : flags[matchIndex];
  if (contourFlag) {
    // Leave room inside the distance limit at the match's depth, even on high slopes.
    const answerBearing = bearings.direction * contourFlag.lateral / contourFlag.depth;
    const minimumBearing = answerBearing - (MAX_MATCH_DISTANCE - 1) / contourFlag.depth;
    bearings.target = Math.max(bearings.target, minimumBearing);

    for (const bearing of [bearings.target + .032, bearings.patchLeft]) {
      const joinDepth = planeContourDepth(terrain, targetAltitude, bearings.direction * bearing);
      terrain.nearDepth = Math.min(terrain.nearDepth, joinDepth - .4);
      terrain.farDepth = Math.max(terrain.farDepth, joinDepth + .4);
    }
  }
  const targetBearing = bearings.direction * bearings.target;
  const targetPosition = targetGroundPosition(targetAltitude, targetBearing, contourFlag, distanceFraction);
  terrain.foregroundGrade = Math.min(0, targetAltitude / targetPosition.depth, targetAltitude / terrain.nearDepth,
    ...flags.map(flag => flag.altitude / flag.depth));
  return {
    target: { ...targetPosition, altitude: targetAltitude },
    choices: flags.sort((a, b) => a.lateral / a.depth - b.lateral / b.depth),
    terrain,
    bearings,
    contourFlag,
    targetOcclusion: targetPosition.depth >= 34 && Math.random() < .35 ? .13 + Math.random() * .23 : 0,
  };
}

function shuffledFractions() {
  return shuffle(Array.from({ length: ROUND_COUNT }, (_, index) => (index + Math.random()) / ROUND_COUNT));
}

function startSet() {
  const zeroRound = Math.floor(Math.random() * ROUND_COUNT);
  const heightFractions = shuffledFractions();
  const distanceFractions = shuffledFractions();
  rounds = heightFractions.map((heightFraction, index) => makeRound(index === zeroRound, heightFraction, distanceFractions[index]));
  roundIndex = 0;
  results = [];
  summary.hidden = true;
  exercise.hidden = false;
  showRound();
}

function updateProgress() {
  progressLabel.textContent = summary.hidden ? `Exercise ${roundIndex + 1} of ${ROUND_COUNT}` : "Set complete";
  progressSteps.replaceChildren(...rounds.map((_, index) => {
    const step = document.createElement("span");
    if (index < results.length) {
      step.className = results[index] ? "correct" : "incorrect";
    } else if (index === roundIndex) {
      step.className = "current";
    }
    return step;
  }));
}

function showRound() {
  const round = rounds[roundIndex];
  // The generated A–F order belongs to the zero-step decision point.
  setViewpoint(0);
  selectedChoice = null;
  feedback.textContent = "Press 1–7 to answer.";
  submitLabel.textContent = "Check answer";
  submitAnswer.disabled = true;

  choices.innerHTML = ANSWERS.map((letter, index) => {
    const isFlag = index < ZERO_INDEX;
    const name = isFlag ? `Flag ${letter}` : "Z, no matching flag";
    return `
      <label class="choice${isFlag ? "" : " zero-choice"}">
        <input type="radio" name="flag" value="${index}" aria-label="${name}" aria-keyshortcuts="${index + 1}">
        <span class="choice-body">
          <span class="choice-letter" aria-hidden="true">${letter}</span>
          ${isFlag ? '<small class="choice-altitude"></small>' : '<strong class="choice-caption">No match</strong>'}
          <kbd class="choice-shortcut" aria-hidden="true">${index + 1}</kbd>
          <span class="choice-status" aria-hidden="true"></span>
        </span>
      </label>`;
  }).join("");

  markers.replaceChildren(...round.choices.map((_, index) => {
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "flag-label";
    marker.tabIndex = -1;
    marker.setAttribute("aria-label", `Select flag ${ANSWERS[index]}`);
    marker.setAttribute("aria-pressed", "false");
    marker.innerHTML = `<span class="marker-tag" aria-hidden="true">${ANSWERS[index]}</span>`;
    marker.addEventListener("click", () => {
      const radio = choices.children[index].querySelector("input");
      radio.checked = true;
      radio.focus({ preventScroll: true });
      selectChoice(index);
    });
    return marker;
  }));

  updateProgress();
  drawScene();
}

function selectChoice(index) {
  selectedChoice = index;
  submitAnswer.disabled = false;
  for (const [choiceIndex, marker] of Array.from(markers.children).entries()) {
    marker.classList.toggle("selected", choiceIndex === index);
    marker.setAttribute("aria-pressed", String(choiceIndex === index));
  }
  drawScene();
}

function correctChoice() {
  const { target, choices: flags } = rounds[roundIndex];
  const match = flags.findIndex(flag => flag.altitude === target.altitude);
  return match === -1 ? ZERO_INDEX : match;
}

function altitudeInMetres(altitude) {
  return `${altitude.toFixed(2)} m`;
}

function checkAnswer() {
  const round = rounds[roundIndex];
  const match = correctChoice();
  const correct = selectedChoice === match;
  results.push(correct);

  for (const [index, choice] of Array.from(choices.children).entries()) {
    choice.querySelector("input").disabled = true;
    const flag = round.choices[index];
    const marker = flag ? markers.children[index] : null;
    if (flag) {
      choice.querySelector("small").textContent = `Alt. ${altitudeInMetres(flag.altitude)}`;
      marker.disabled = true;
      marker.classList.remove("selected");
    }
    if (index === match || index === selectedChoice) {
      const state = index === match ? "correct" : "incorrect";
      choice.classList.add(state);
      marker?.classList.add(state);
      choice.querySelector(".choice-status").textContent = index === match ? "✓" : "×";
    }
  }

  const heading = document.createElement("strong");
  const answer = match === ZERO_INDEX ? "Z is the answer." : `Flag ${ANSWERS[match]} matches the target.`;
  heading.textContent = correct ? `Correct! ${answer}` : answer;
  const targetAltitude = altitudeInMetres(round.target.altitude);
  const detail = match === ZERO_INDEX
    ? `Every option is at least 0.5 m from the target altitude of ${targetAltitude}.`
    : `Both pole bases are at ${targetAltitude} altitude.`;
  const chosenFlag = round.choices[selectedChoice];
  const selectedAltitude = !correct && chosenFlag ? ` Flag ${ANSWERS[selectedChoice]} is at ${altitudeInMetres(chosenFlag.altitude)}.` : "";
  feedback.replaceChildren(heading, document.createTextNode(detail + selectedAltitude));
  submitLabel.textContent = roundIndex === ROUND_COUNT - 1 ? "View results" : "Next exercise";
  submitAnswer.focus({ preventScroll: true });
  if (!horizonIsVisible()) feedback.scrollIntoView({ block: "nearest" });
  updateProgress();
  drawScene();
}

function horizonIsVisible() {
  const bounds = scene.getBoundingClientRect();
  const view = viewport.getBoundingClientRect();
  const horizon = bounds.top + bounds.height / 2;
  return horizon >= Math.max(0, view.top) && horizon <= Math.min(window.innerHeight, view.bottom);
}

function focusField() {
  fieldHeading.focus({ preventScroll: true });
  if (!horizonIsVisible()) scene.closest("section").scrollIntoView({ block: "nearest" });
}

function setViewpoint(steps) {
  viewpointSteps = steps;
  const atDecisionPoint = steps === 0;
  markers.hidden = !atDecisionPoint;
  resetViewpoint.disabled = atDecisionPoint;
  const count = Math.abs(steps);
  viewpointStatus.textContent = atDecisionPoint
    ? "Decision point"
    : `${count} ${count === 1 ? "step" : "steps"} ${steps < 0 ? "left" : "right"}`;
}

exercise.addEventListener("change", event => {
  if (event.target.name === "flag") selectChoice(Number(event.target.value));
});

exercise.addEventListener("submit", event => {
  event.preventDefault();
  if (selectedChoice === null) return;
  if (results.length === roundIndex) {
    checkAnswer();
  } else if (roundIndex + 1 < ROUND_COUNT) {
    roundIndex++;
    showRound();
    focusField();
  } else {
    exercise.hidden = true;
    summary.hidden = false;
    summaryScore.textContent = `You answered ${results.filter(Boolean).length} of ${ROUND_COUNT} correctly.`;
    updateProgress();
    summaryTitle.focus();
  }
});

document.addEventListener("keydown", event => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || help.open) return;
  if (event.target === zoomInput || event.target === zoomSlider) return;
  if (!event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    event.preventDefault();
    setViewpoint(viewpointSteps + (event.key === "ArrowLeft" ? -1 : 1));
    drawScene();
    return;
  }
  if (event.repeat || exercise.hidden || results.length !== roundIndex || !/^[1-7]$/.test(event.key)) return;

  event.preventDefault();
  const index = Number(event.key) - 1;
  choices.children[index].querySelector("input").checked = true;
  selectChoice(index);
  exercise.requestSubmit(submitAnswer);
});

resetViewpoint.addEventListener("click", () => {
  viewport.focus({ preventScroll: true });
  setViewpoint(0);
  drawScene();
});

function syncFlagLabelScroll() {
  const left = viewport.scrollLeft;
  markers.style.transform = `translateX(${-left}px)`;
  scene.style.setProperty("--view-left", `${left}px`);
  scene.style.setProperty("--view-right", `${Math.max(0, scene.clientWidth - viewport.clientWidth - left)}px`);
}

function setViewZoom(value) {
  const next = Number.isFinite(value)
    ? Math.max(Number(zoomInput.min), Math.min(Number(zoomInput.max), value))
    : zoomPercent;
  zoomInput.value = String(next);
  zoomSlider.value = String(next);
  zoomSlider.setAttribute("aria-valuetext", `${next} percent`);
  if (next === zoomPercent) return;

  zoomPercent = next;
  viewport.style.setProperty("--scene-zoom", String(next / 100));
  if (zoomFrame !== null) return;
  zoomFrame = requestAnimationFrame(() => {
    zoomFrame = null;
    viewport.scrollLeft = (scene.clientWidth - viewport.clientWidth) / 2;
    viewport.scrollTop = (scene.clientHeight - viewport.clientHeight) / 2;
    syncFlagLabelScroll();
    drawScene();
  });
}

zoomSlider.addEventListener("input", () => setViewZoom(zoomSlider.valueAsNumber));
zoomInput.addEventListener("change", () => setViewZoom(zoomInput.valueAsNumber));
zoomInput.addEventListener("keydown", event => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  setViewZoom(zoomInput.valueAsNumber);
});
viewport.addEventListener("scroll", syncFlagLabelScroll, { passive: true });

document.querySelector("#open-help").addEventListener("click", () => help.showModal());
contourToggle.addEventListener("click", () => {
  contourCanvas.hidden = !contourCanvas.hidden;
  contourToggle.setAttribute("aria-pressed", String(!contourCanvas.hidden));
  drawScene();
});
angleToggle.addEventListener("click", () => {
  angleScale.hidden = !angleScale.hidden;
  angleToggle.setAttribute("aria-pressed", String(!angleScale.hidden));
  drawScene();
});
document.querySelector("#new-set").addEventListener("click", () => {
  startSet();
  focusField();
});

function project(camera, lateral, altitude, depth) {
  return {
    x: camera.width / 2 + camera.focal * (lateral - camera.lateral) / depth,
    y: camera.horizon - camera.focal * (altitude - EYE_HEIGHT) / depth,
  };
}

function flagGeometry(camera, { lateral, depth, altitude }) {
  return {
    base: project(camera, lateral, altitude, depth),
    top: project(camera, lateral, altitude + FLAG_CLEARANCE + FLAG_SIDE, depth),
    side: camera.focal * FLAG_SIDE / depth,
  };
}

function smoothstep(start, end, value) {
  const fraction = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return fraction * fraction * (3 - 2 * fraction);
}

function terrainBlend(start, end, value) {
  const fraction = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return fraction ** 3 * (10 + fraction * (-15 + 6 * fraction));
}

function bearingBlend(bearings, bearing) {
  const start = bearings.target + .032;
  const fraction = Math.max(0, Math.min(1, (bearing - start) / (bearings.patchLeft - start)));
  // Keep the cross-slope transition gradual through the middle and ease both ends.
  if (fraction < .25 || fraction > .75) {
    const edge = 4 * Math.min(fraction, 1 - fraction);
    const eased = edge ** 3 * (1 - .5 * edge) / 3;
    return fraction < .25 ? eased : 1 - eased;
  }
  return (fraction - .125) / .75;
}

function planeContourDepth(terrain, altitude, bearing) {
  return (altitude - terrain.originAltitude) / (terrain.depthGrade + terrain.lateralGrade * bearing);
}

function connectingContourDepth(round, bearing) {
  const mix = bearingBlend(round.bearings, bearing);
  const planeDepth = planeContourDepth(round.terrain, round.target.altitude, round.bearings.direction * bearing);
  return round.target.depth + mix * (planeDepth - round.target.depth);
}

function curvedApproach(altitude, depth, anchorDepth, foregroundGrade, occlusion) {
  const distanceRatio = depth / anchorDepth;
  const runout = distanceRatio <= 1 ? distanceRatio : 1 + .6 * Math.tanh((distanceRatio - 1) / .6);
  const foreground = foregroundGrade * depth;
  const approach = foreground + terrainBlend(0, 1, distanceRatio) * (altitude * runout - foreground);
  if (!occlusion) return approach;

  // The crest can cover the lowest part of a pole while leaving the flag above it.
  const crest = terrainBlend(.24, .61, distanceRatio) * (1 - terrainBlend(.61, .97, distanceRatio));
  const crestAltitude = EYE_HEIGHT + (altitude + occlusion - EYE_HEIGHT) * distanceRatio;
  return approach + crest * (crestAltitude - approach);
}

function slopeApproach(terrain, bearing, depth) {
  const runout = depth <= terrain.farDepth ? depth : terrain.farDepth + 19 * Math.tanh((depth - terrain.farDepth) / 19);
  const grade = terrain.depthGrade + terrain.lateralGrade * bearing;
  const plane = terrain.originAltitude + grade * runout;
  if (depth >= terrain.nearDepth) return plane;

  // Ease from the shared foreground into the plane with a gradual change of grade.
  const rise = terrain.foregroundGrade * depth;
  return rise + terrainBlend(0, terrain.nearDepth, depth) * (plane - rise);
}

function rollingTerrain(phase, lateral, depth) {
  const foreground = 1.05 * Math.sin(lateral * .17 + depth * .087 + phase)
    + .53 * Math.cos(lateral * .29 - depth * .23 - phase);
  const foothills = 4.2 * Math.exp(-(((depth - 69) / 30) ** 2))
    * (.62 + .38 * Math.sin(lateral * .081 - depth * .042 + phase));
  const hills = 14 * Math.exp(-(((depth - 144) / 56) ** 2))
    * (.64 + .36 * Math.sin(lateral * .054 + depth * .026 + phase * .8));
  const distantHills = 25 * Math.exp(-(((depth - 316) / 108) ** 2))
    * (.68 + .32 * Math.cos(lateral * .031 - depth * .014 - phase));
  return terrainBlend(0, 18, depth) * (foreground + foothills + hills + distantHills);
}

function surfaceAltitude(round, lateral, depth) {
  if (depth <= 0) return 0;
  const { terrain, target, contourFlag, bearings } = round;
  const worldBearing = lateral / depth;
  const bearing = bearings.direction * worldBearing;
  const mix = bearingBlend(bearings, bearing);
  const sideFalloff = Math.max(bearings.target - .034 - bearing, bearing - bearings.patchRight, 0);
  const farEdge = Math.max(terrain.farDepth, target.depth) + 8;
  const weight = (1 - terrainBlend(0, .52, sideFalloff)) * (1 - terrainBlend(farEdge, farEdge + 85, depth));
  const foreground = terrain.foregroundGrade * depth;
  const foregroundEdge = Math.min(20, target.depth, terrain.nearDepth);
  const foregroundBlend = terrainBlend(2, foregroundEdge, depth);
  if (foregroundBlend === 0) return foreground;
  if (weight === 0) {
    const ground = rollingTerrain(terrain.phase, lateral, depth);
    return foreground + foregroundBlend * (ground - foreground);
  }

  let approach;
  if (mix === 0) {
    approach = curvedApproach(target.altitude, depth, target.depth, terrain.foregroundGrade, round.targetOcclusion);
  } else if (mix === 1) {
    approach = slopeApproach(terrain, worldBearing, depth);
  } else {
    let targetDepth = target.depth;
    let slopeDepth = depth;
    if (contourFlag) {
      // Warp both profiles to the same contour depth before blending them.
      const planeDepth = planeContourDepth(terrain, target.altitude, worldBearing);
      targetDepth += mix * (planeDepth - targetDepth);
      slopeDepth *= planeDepth / targetDepth;
    }
    const targetHeight = curvedApproach(target.altitude, depth, targetDepth, terrain.foregroundGrade, round.targetOcclusion);
    const slopeHeight = slopeApproach(terrain, worldBearing, slopeDepth);
    approach = targetHeight + mix * (slopeHeight - targetHeight);
  }
  if (weight < 1) {
    const ground = rollingTerrain(terrain.phase, lateral, depth);
    approach = ground + weight * (approach - ground);
  }
  return foreground + foregroundBlend * (approach - foreground);
}

function terrainSightline(round, lateral, depth, cameraLateral = 0) {
  const bearing = (lateral - cameraLateral) / depth;
  let highestAltitude = -Infinity;
  for (let distance = 1; distance < depth; distance += Math.max(.4, distance * .025)) {
    const terrainHeight = surfaceAltitude(round, cameraLateral + distance * bearing, distance);
    const projectedHeight = EYE_HEIGHT + (terrainHeight - EYE_HEIGHT) * depth / distance;
    highestAltitude = Math.max(highestAltitude, projectedHeight);
  }
  return highestAltitude;
}

function terrainColor(round, lateral, depth) {
  const step = .35;
  const lateralGrade = (surfaceAltitude(round, lateral + step, depth) - surfaceAltitude(round, lateral - step, depth)) / (2 * step);
  const depthGrade = (surfaceAltitude(round, lateral, depth + step) - surfaceAltitude(round, lateral, depth - step)) / (2 * step);
  const [sunX, sunY, sunZ] = round.terrain.sunDirection;
  const cosine = (-lateralGrade * sunX + sunY - depthGrade * sunZ)
    / Math.hypot(lateralGrade, 1, depthGrade);
  const sunlight = .46 + .72 * Math.max(0, cosine);
  const grass = 1 + .034 * Math.sin(lateral * .24 + depth * .21 + round.terrain.phase);
  const light = sunlight * grass;
  const haze = .81 * (1 - Math.exp(-depth / 190));
  return [
    148 * light * (1 - haze) + 211 * haze,
    168 * light * (1 - haze) + 221 * haze,
    109 * light * (1 - haze) + 212 * haze,
  ];
}

function drawTerrain(camera, round) {
  const { width, height, focal, horizon, lateral: cameraLateral } = camera;
  if (terrainFrame?.round === round && terrainFrame.width === width && terrainFrame.height === height
    && terrainFrame.focal === focal && terrainFrame.cameraLateral === cameraLateral) return;
  const columns = Math.min(width, 960);
  const rows = Math.max(1, Math.round(height * columns / width));
  terrainCanvas.width = columns;
  terrainCanvas.height = rows;
  const image = terrainContext.createImageData(columns, rows);
  const pixels = image.data;
  const viewDepths = new Float32Array(columns * rows);
  const depths = [round.target.depth, ...round.choices.map(flag => flag.depth)];
  for (let depth = 1; depth <= 540; depth += Math.max(.36, depth * .029)) depths.push(depth);
  depths.sort((a, b) => a - b);

  // Each camera column follows one ground bearing. Near terrain paints first,
  // so distant terrain can only fill pixels still visible above its silhouette.
  for (let column = 0; column < columns; column++) {
    const bearing = ((column + .5) * width / columns - width / 2) / focal;
    let remainingRow = rows - 1;
    let silhouette = rows;
    let silhouetteColor;
    let silhouetteDepth;
    let previousDepth = depths[0];
    let previousY = rows;
    let previousColor;
    for (const depth of depths) {
      const lateral = cameraLateral + bearing * depth;
      const altitude = surfaceAltitude(round, lateral, depth);
      const y = (horizon - focal * (altitude - EYE_HEIGHT) / depth) * rows / height;
      let color;
      if (y < silhouette) {
        color = terrainColor(round, lateral, depth);
        silhouetteColor = color;
        silhouetteDepth = depth;
        silhouette = y;
        const lastRow = Math.max(0, Math.ceil(y - .5));
        if (remainingRow >= lastRow) {
          const startColor = previousColor ?? terrainColor(round, cameraLateral + bearing * previousDepth, previousDepth);
          for (; remainingRow >= lastRow; remainingRow--) {
            const fraction = (previousY - remainingRow - .5) / (previousY - y);
            const index = remainingRow * columns + column;
            const offset = index * 4;
            viewDepths[index] = 1 / ((1 - fraction) / previousDepth + fraction / depth);
            for (let channel = 0; channel < 3; channel++) {
              pixels[offset + channel] = startColor[channel] + fraction * (color[channel] - startColor[channel]);
            }
            pixels[offset + 3] = 255;
          }
          if (remainingRow < 0 && y <= 0) break;
        }
      }
      previousDepth = depth;
      previousY = y;
      previousColor = color;
    }
    const edge = Math.floor(silhouette);
    if (edge >= 0 && edge < rows) {
      const offset = (edge * columns + column) * 4;
      pixels.set(silhouetteColor, offset);
      pixels[offset + 3] = 255 * (edge + 1 - silhouette);
      viewDepths[edge * columns + column] = silhouetteDepth;
    }
  }
  terrainContext.putImageData(image, 0, 0);
  terrainFrame = { round, width, height, focal, cameraLateral, columns, rows, viewDepths };
}

function drawContours(camera, round) {
  const frame = terrainFrame;
  if (!frame.contoursDrawn) {
    const { columns, rows, viewDepths } = frame;
    contourCanvas.width = columns;
    contourCanvas.height = rows;
    const image = contourContext.createImageData(columns, rows);
    const altitudes = new Float32Array(viewDepths.length);
    for (let row = 0; row < rows; row++) {
      const verticalTangent = (camera.horizon - (row + .5) * camera.height / rows) / camera.focal;
      for (let column = 0; column < columns; column++) {
        const index = row * columns + column;
        altitudes[index] = EYE_HEIGHT + viewDepths[index] * verticalTangent;
      }
    }

    // Measure the local altitude change per pixel to keep line widths uniform in perspective.
    for (let row = 1; row < rows - 1; row++) {
      for (let column = 1; column < columns - 1; column++) {
        const index = row * columns + column;
        const depth = viewDepths[index];
        if (!depth || depth >= 200) continue;
        const altitude = altitudes[index];
        const difference = offset => {
          const neighbor = viewDepths[index + offset];
          return neighbor && Math.abs(neighbor - depth) < Math.max(.8, depth * .13)
            ? Math.abs(altitudes[index + offset] - altitude) : 0;
        };
        const across = Math.max(difference(-1), difference(1));
        const vertical = Math.max(difference(-columns), difference(columns));
        const gradient = Math.min(.25, Math.hypot(across, vertical));
        if (gradient < .0001) continue;

        const level = Math.round(altitude / CONTOUR_INTERVAL) * CONTOUR_INTERVAL;
        const regularLine = 1 - smoothstep(.1, .95, Math.abs(altitude - level) / gradient);
        const targetLine = 1 - smoothstep(.45, 1.4, Math.abs(altitude - round.target.altitude) / gradient);
        const fade = 1 - smoothstep(65, 200, depth);
        const offset = index * 4;
        if (targetLine > regularLine * .58) {
          image.data.set([255, 235, 162, 225 * fade * targetLine], offset);
        } else if (regularLine > 0) {
          image.data.set([49, 62, 37, 154 * fade * regularLine], offset);
        }
      }
    }
    contourContext.putImageData(image, 0, 0);
    frame.contoursDrawn = true;
  }

  if (!round.contourFlag) return;
  if (!frame.trace) {
    const { direction, target } = round.bearings;
    const endBearing = direction * round.contourFlag.lateral / round.contourFlag.depth;
    frame.trace = Array.from({ length: 101 }, (_, index) => {
      const bearing = target + (endBearing - target) * index / 100;
      const depth = connectingContourDepth(round, bearing);
      const lateral = depth * direction * bearing;
      return {
        ...project(camera, lateral, round.target.altitude, depth),
        obscured: terrainSightline(round, lateral, depth, camera.lateral) > round.target.altitude + .01,
      };
    });
  }
  context.lineJoin = "round";
  context.lineWidth = 3.5;
  context.strokeStyle = "#514523d9";
  traceContour(frame.trace, false);
  context.lineWidth = 1.8;
  context.strokeStyle = "#ffeba2";
  traceContour(frame.trace, false);
  context.setLineDash([4, 4]);
  context.strokeStyle = "#ffeba2df";
  traceContour(frame.trace, true);
  context.setLineDash([]);
}

function traceContour(points, obscured) {
  context.beginPath();
  let drawing = false;
  for (let index = 1; index < points.length; index++) {
    const point = points[index];
    if (point.obscured !== obscured) {
      drawing = false;
      continue;
    }
    if (!drawing) context.moveTo(points[index - 1].x, points[index - 1].y);
    context.lineTo(point.x, point.y);
    drawing = true;
  }
  context.stroke();
}

function drawSightingAngles({ width, height, horizon, focal }) {
  const labels = [];
  const gutter = width <= 688 ? 30 : 43;
  context.strokeStyle = "#51446134";
  context.lineWidth = 1;
  context.beginPath();
  for (const degrees of [8, 6, 4, 2, -2, -4, -6, -8]) {
    const slope = Math.tan(degrees * Math.PI / 180);
    const elevationY = x => horizon - slope * Math.hypot(focal, x - width / 2);
    const y = elevationY(gutter);
    if (y < 14 || y > height - 14) continue;
    context.moveTo(gutter, y);
    for (let segment = 1; segment <= 16; segment++) {
      const x = gutter + (width - gutter) * segment / 16;
      context.lineTo(x, elevationY(x));
    }
    const label = document.createElement("span");
    label.className = "angle-tick";
    label.style.top = `${y}px`;
    label.textContent = `${degrees > 0 ? "+" : "−"}${Math.abs(degrees)}°`;
    labels.push(label);
  }
  context.stroke();
  angleTicks.replaceChildren(...labels);
  calibrationWindow.style.width = `${2 * focal * Math.tan(CALIBRATION_HALF_ANGLE)}px`;
}

function drawHorizon({ width, horizon }) {
  context.setLineDash([5, 4]);
  context.beginPath();
  context.moveTo(0, horizon);
  context.lineTo(width, horizon);
  context.strokeStyle = "#fffaf3ba";
  context.lineWidth = 2.5;
  context.stroke();
  context.strokeStyle = "#8161aa";
  context.lineWidth = 1;
  context.stroke();
  context.setLineDash([]);
}

function drawFlag(camera, round, { lateral, depth, altitude }, { base, top, side }, accent) {
  if (top.x + side <= 0 || top.x >= camera.width) return false;
  const sightline = terrainSightline(round, lateral, depth, camera.lateral);
  const poleEnd = sightline > altitude ? project(camera, lateral, sightline, depth).y : base.y;
  if (poleEnd === base.y) {
    const groundRadius = Math.max(4, side * .51);
    context.beginPath();
    context.ellipse(base.x, base.y, groundRadius, groundRadius * .29, 0, 0, 2 * Math.PI);
    context.fillStyle = accent ? `${accent}40` : "#65527733";
    context.fill();
  }

  if (poleEnd > top.y) {
    context.beginPath();
    context.moveTo(base.x, poleEnd);
    context.lineTo(top.x, top.y);
    context.lineWidth = Math.max(1.2, side * .066);
    context.strokeStyle = accent || "#50445d";
    context.stroke();
  }

  // The generated decision point has clear sightlines to the fabric of every flag.
  // From a stepped viewpoint, foreground hills may cover some of the fabric.
  let clipHeights;
  if (camera.lateral !== 0) {
    const samples = 4;
    const bottom = top.y + side;
    const edges = Array.from({ length: samples + 1 }, (_, index) => {
      const sampleX = lateral + FLAG_SIDE * index / samples;
      const height = index === 0 ? sightline : terrainSightline(round, sampleX, depth, camera.lateral);
      return Math.max(top.y, Math.min(bottom, project(camera, sampleX, height, depth).y));
    });
    if (edges.every(y => y <= top.y)) return false;
    if (edges.some(y => y < bottom)) clipHeights = edges;
  }
  if (clipHeights) {
    context.save();
    context.beginPath();
    context.moveTo(top.x, top.y - 1);
    context.lineTo(top.x + side, top.y - 1);
    for (let index = clipHeights.length - 1; index >= 0; index--) {
      context.lineTo(top.x + side * index / (clipHeights.length - 1), clipHeights[index]);
    }
    context.closePath();
    context.clip();
  }

  context.fillStyle = "#fffdf7";
  context.fillRect(top.x, top.y, side, side);
  context.beginPath();
  context.moveTo(top.x + side, top.y);
  context.lineTo(top.x + side, top.y + side);
  context.lineTo(top.x, top.y + side);
  context.closePath();
  context.fillStyle = "#f2753d";
  context.fill();
  context.lineWidth = Math.min(.8, side * .18);
  context.strokeStyle = "#855743a6";
  context.strokeRect(top.x, top.y, side, side);
  if (clipHeights) context.restore();
  return true;
}

function positionFlagLabels(geometries) {
  const centers = geometries.map(({ top, side }, index) => ({ x: top.x + side / 2, index }));
  centers.sort((a, b) => a.x - b.x);
  const rowEnds = [];
  for (const { x, index } of centers) {
    const availableRow = rowEnds.findIndex(end => x - end >= 19);
    const row = availableRow === -1 ? rowEnds.length : availableRow;
    rowEnds[row] = x;
    const marker = markers.children[index];
    marker.style.left = `${x}px`;
    marker.style.zIndex = String(geometries.length - row);
    marker.style.setProperty("--label-offset", `${4 + row * 21}px`);
  }

  const height = `${29 + (rowEnds.length - 1) * 21}px`;
  if (flagRail.style.height !== height) {
    const keepAlignment = window.scrollY > 0 && horizonIsVisible();
    const previousTop = keepAlignment ? scene.getBoundingClientRect().top : 0;
    flagRail.style.height = height;
    if (keepAlignment) window.scrollBy(0, scene.getBoundingClientRect().top - previousTop);
  }
}

function drawScene() {
  const width = scene.clientWidth;
  const height = scene.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(8_000_000 / (width * height)));
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  context.clearRect(0, 0, width, height);

  const camera = {
    width,
    height,
    horizon: height / 2,
    focal: zoomPercent / 100 * Math.min(viewport.offsetHeight * 3.05, (viewport.clientWidth - 74) / (2 * MAX_BEARING_TANGENT)),
    lateral: viewpointSteps * VIEW_STEP_METRES,
  };
  syncFlagLabelScroll();
  const round = rounds[roundIndex];
  drawTerrain(camera, round);
  if (!contourCanvas.hidden) drawContours(camera, round);
  if (!angleScale.hidden) drawSightingAngles(camera);
  drawHorizon(camera);

  const flags = [round.target, ...round.choices];
  const geometries = flags.map(flag => flagGeometry(camera, flag));
  if (viewpointSteps === 0) positionFlagLabels(geometries.slice(1));
  const targetGeometry = geometries[0];
  targetMarker.style.left = `${targetGeometry.top.x + targetGeometry.side / 2}px`;
  targetMarker.style.top = `${targetGeometry.top.y - 31}px`;

  const checked = results.length > roundIndex;
  const match = checked ? correctChoice() : null;
  const farToNear = flags.map((_, index) => index).sort((a, b) => flags[b].depth - flags[a].depth);
  for (const index of farToNear) {
    let accent = null;
    if (index === 0 || (!checked && index - 1 === selectedChoice)) accent = "#774cc1";
    if (index - 1 === match) accent = "#237051";
    if (checked && index - 1 === selectedChoice && index - 1 !== match) accent = "#9c442e";
    const visible = drawFlag(camera, round, flags[index], geometries[index], accent);
    if (index === 0) targetMarker.hidden = !visible;
  }
}

for (const label of document.querySelectorAll("[data-eye-height]")) label.textContent = `${EYE_HEIGHT} m`;
startSet();
new ResizeObserver(drawScene).observe(scene);

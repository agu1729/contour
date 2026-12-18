# Trail Orienteering Flag Height Trainer

Practise judging whether two Trail Orienteering flags are planted at the same ground altitude. Each exercise presents a target and a group of flags on a slope.

## Run the trainer

Open [`index.html`](index.html) in a browser with JavaScript enabled. Keep `app.js` and `styles.css` in the same folder as the HTML file. The trainer runs locally and works offline. Select **How to play** for a quick reference in the app.

## Work through an exercise

1. Find the flag marked **Target**. Each exercise begins at the **decision point**, where the letters **A–F** above the perspective view line up with their flags.
2. Compare the altitude where each pole meets the ground. Use the dashed **0° Horizon** as a reference. Estimate the vertical offset of each pole base from the line in flag sides, counting above and below in opposite directions. Matching bases have the same offset in flag sides. If the terrain hides a base, use the displayed flag dimensions to convert the ground clearance to flag sides, then estimate that far below the bottom edge of the flag.
3. Select **A–F** if a flag matches the target, or **Z** if none matches. Click an answer card or one of the letters above the view, then choose **Check answer**. To submit immediately, press **1–6** for **A–F**, or **7** for **Z**.
4. Review the correct answer and the revealed altitudes. Choose **Next exercise** to continue. At the end, choose **View results** to see your score, then **Start a new set** for fresh exercises.

## Use parallax to judge depth

Press **←** or **→** to take a sideways step. Your view keeps pointing straight ahead, and nearby flags and terrain shift more across the screen than distant ones. The status beside **Reset viewpoint** shows how many steps you have taken from the decision point.

The letters above the view disappear while you are away from the decision point because the flags can change their apparent order. Choose **Reset viewpoint**, or step back to the starting position, to restore the labels and identify your answer.

## Calibrate the view

1. Turn on **Sighting angles** below the perspective view. It adds elevation guides and a centered angular window at the horizon.
2. From your normal viewing position, hold your thumb out at arm’s length and use **Zoom** to match the window width to your thumb. Drag the slider or enter a percentage and press **Enter**. Click the view again to use the exercise shortcuts.
3. Scroll the page to align the **0° Horizon** with your straight-ahead eye level. At higher zoom, you can also scroll inside the perspective view to inspect other parts of the scene.

## Use the contour hint

Turn on **Contour hint** to see lines of equal ground altitude. The target’s level is highlighted. When a matching flag exists, the highlighted contour reaches its pole base. Dashed portions of that highlight indicate sections hidden behind terrain from your current viewpoint.

## Modelling framework

The terrain is a height field that gives an altitude for each position on the ground. A planar slope supports the option flags and blends into the surrounding hills. The generator checks both ground spacing and altitude separation. A matching exercise places the target and answer on the same connected contour, while a **Z** exercise gives the target a distinct altitude.

A level pinhole camera projects the world onto the screen. A flag’s apparent size and its pole base’s signed displacement from the horizon both scale inversely with forward depth. Their ratio depends on altitude, which is why the flag works as a ruler. A sideways step translates the camera across the same terrain with its viewing direction held parallel.

The Canvas renderer samples sightlines through the height field to determine what the terrain hides. It shades the visible surface using its local slope and a single direction of parallel sunlight for each scene.

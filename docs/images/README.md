# README gallery

The Shazarch logo (`shazarch.png`, and `shazarch-dark.png` for dark themes) comes from
Shazarch's brand files. `shazarch-on-white.png` adds a white background and margin to the
colour logo so it remains visible in Markdown renderers with dark themes. These images are
not covered by EPSq's licence.

The four opening illustrations represent modelling, the Assistant, review and history. The screenshots
show EPSq with the official LoD 2 tile and terrain of Berlin Mitte. The survey and building
register are training examples. [Dataset source and case files](../../cases/berlin-mitte/README.md)

To refresh the gallery, run the [Berlin tutorial](../tutorial/berlin-mitte.md) and open the
editor in light mode. Capture the following views at a square viewport, about 1040 × 1040 px:

1. **Find a building.** Search for `Landgericht` and select `DEBE01YYK000019h`. Leave the
   Model and Inspector panels open.
2. **Compare roof shapes.** Select part `DEBE3DHRvSUoxIfN`, open the roof correction tool,
   choose Gable and turn on **Show the shape before the change**. Fold the Model panel to
   make room for the preview.
3. **Review the evidence.** Open the case colleague's draft about the court's storeys and
   select **Review and commit**. Show the proposed value and the source in the Changes tab.

4. **Compare heights.** Add the case's DGM1 GeoTIFF and use **Heights here** to pick a point
   on a roof. Frame both the city model and the card with the model and terrain values.
5. **Draw from measurements.** Show the case's DGM1. Select `DEBE01YYK000017e`, fold the
   Model panel and frame the selection in the oblique view. Start a new building and use
   `5.7` then P near a courtyard facade. Hover over the draped guide to show the snap
   and the drawing-plane elevation.
6. **Locate a geometry defect.** Run **Check the geometry** on the part `DEBE3DgoWdz1uUeQ`,
   a solid without one of its sides. Use **Show in the view** and show its finding in the
   Inspector.
7. **Ask the Assistant.** With a language model set up, open the Assistant and choose the
   **Geometry problems** request. Once it has answered, fold the Model panel, frame the
   selection and unfold the answer's steps. Its words vary with the model; the counts do not.

Use the current interface and wait for the viewport to finish loading. Save the captures
as WebP at their original size, and check that the README thumbnails link to the full images.

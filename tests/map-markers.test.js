const assert = require('node:assert/strict');
const { test } = require('node:test');
const { replaceMarkers, popupContent } = require('../assets/js/map-markers');

test('refresh clears prior markers, deduplicates the data and skips invalid locations', () => {
  const layers = new Set();
  const map = {
    removeLayer(marker) { layers.delete(marker); },
  };
  const makeMarker = ({ id }) => {
    const marker = { id };
    layers.add(marker);
    return marker;
  };
  const a = { id: 'a', lat: 0, lng: 0 };
  const b = { id: 'b', lat: 22, lng: 88 };
  const invalid = { id: 'c', lat: null, lng: 88 };

  let markers = replaceMarkers(map, [], [a, a, b, invalid], makeMarker);
  assert.deepEqual([...layers], [{ id: 'a' }, { id: 'b' }]);
  markers = replaceMarkers(map, markers, [b], makeMarker);
  assert.deepEqual([...layers], [{ id: 'b' }]);
  assert.deepEqual(replaceMarkers(map, markers, [], makeMarker), []);
  assert.equal(layers.size, 0);
});

test('popup content is created as text nodes', () => {
  const document = {
    createElement(tag) {
      return {
        tag, children: [],
        appendChild(child) { this.children.push(child); },
      };
    },
  };
  const popup = popupContent(document, 'Clinic <East> & West', ['Ground floor', '']);
  assert.deepEqual(popup.children.map(el => [el.tag, el.textContent]), [
    ['strong', 'Clinic <East> & West'], ['div', 'Ground floor'],
  ]);
});

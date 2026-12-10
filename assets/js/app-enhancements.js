(function(){
  // Language selection and translations now live in i18n.js (see docs/TRANSLATING.md).

  // Styles for the floating Emergency SOS button (Issue #121). They live in a class, not inline, so the
  // safe-area insets, the media query and :focus-visible can be used. See docs/MOBILE_EMERGENCY_ACCESS.md.
  var FAB_STYLE_ID = 'relief-sos-fab-styles';
  var FAB_CSS =
    '.relief-sos-fab{position:fixed;' +
      'right:max(16px,env(safe-area-inset-right,0px));bottom:max(16px,env(safe-area-inset-bottom,0px));' +
      'z-index:9999;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;' +
      'min-width:48px;min-height:48px;max-width:calc(100vw - 32px);padding:12px 16px;border-radius:999px;' +
      'background:#cc1f1f;color:#fff;font-weight:700;line-height:1.2;text-decoration:none;' +
      'box-shadow:0 8px 16px rgba(0,0,0,.2)}' +
    '.relief-sos-fab:hover{background:#a81818;color:#fff}' +
    '.relief-sos-fab:focus-visible{outline:3px solid #fff;outline-offset:2px;box-shadow:0 0 0 6px #1d4ed8}' +
    // Keep focused and anchored elements out from under the button, and let the last lines of a page scroll clear of it.
    'html{scroll-padding-bottom:88px}' +
    '@media (max-width:640px){body{padding-bottom:calc(72px + env(safe-area-inset-bottom,0px))}}' +
    '@media print{.relief-sos-fab{display:none}}';

  function addFabStyles(doc){
    if(doc.getElementById(FAB_STYLE_ID)) return;
    var style=doc.createElement('style');
    style.id=FAB_STYLE_ID;
    style.textContent=FAB_CSS;
    (doc.head||doc.body).appendChild(style);
  }

  function addEmergencyFab(doc, pathname){
    // Never a second button, even if this script is included twice.
    if(doc.querySelector('.relief-sos-fab')) return null;
    addFabStyles(doc);
    var fab=doc.createElement('a');
    fab.href=(pathname.includes('/pages/')?'../pages/ambulances.html':'pages/ambulances.html');
    fab.className='relief-sos-fab'; fab.setAttribute('data-i18n','sos.fab'); fab.textContent='Emergency SOS';
    doc.body.appendChild(fab);
    return fab;
  }

  if(typeof document!=='undefined'){
    document.addEventListener('DOMContentLoaded',()=>{
      const fab=addEmergencyFab(document, location.pathname);
      if(fab&&window.ReliefI18n){window.ReliefI18n.apply(fab);}
    });
  }
  if(typeof module!=='undefined'&&module.exports){
    module.exports={addEmergencyFab:addEmergencyFab,FAB_CSS:FAB_CSS,FAB_STYLE_ID:FAB_STYLE_ID};
  }
})();

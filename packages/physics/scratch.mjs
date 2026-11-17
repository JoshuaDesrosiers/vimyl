import R from "@dimforge/rapier2d-compat";
import D from "@dimforge/rapier2d-deterministic-compat";
await R.init(); await D.init();
console.log("det version", D.version(), typeof D.World, typeof D.KinematicCharacterController);
const w = new R.World({x:0,y:18.75});
const eq = new R.EventQueue(true);
const AE = R.ActiveEvents.COLLISION_EVENTS;
const floor = w.createRigidBody(R.RigidBodyDesc.fixed());
const fc = w.createCollider(R.ColliderDesc.cuboid(3, 0.3125).setTranslation(3,3.375+0.3125).setActiveEvents(AE), floor);
const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0.625, 2.0).lockRotations());
const bc = w.createCollider(R.ColliderDesc.cuboid(0.3125, 0.34375).setTranslation(0.3125+0.0625, 0.34375+0.0625).setActiveEvents(AE), b);
// kinematic sensor
const k = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(4, 2.5));
const kc = w.createCollider(R.ColliderDesc.cuboid(0.2,0.2).setSensor(true).setActiveEvents(AE).setActiveCollisionTypes(R.ActiveCollisionTypes.ALL), k);
const names = new Map([[bc.handle,"box"],[fc.handle,"floor"],[kc.handle,"sensor"]]);
const ev=(h1,h2,s)=>console.log("  event", names.get(h1), names.get(h2), s);
const t={x:0,y:0};
for (let i=0;i<120;i++){ w.step(eq); eq.drainCollisionEvents(ev); }
b.translation(t); console.log("rest", t.y*16);
// contact point
w.contactPair(bc, fc, (m,f)=>{ const p=m.solverContactPoint(0,{x:0,y:0}); console.log("contact point m", p, "normal", m.normal({x:0,y:0}), f, m.numContacts(), m.numSolverContacts(), m.contactDist(0)); });
// move sensor over the box
console.log("move kinematic sensor onto box");
for (let i=0;i<60;i++){ k.setNextKinematicTranslation({x: 4-i*0.05, y: 3.0}); w.step(eq); eq.drainCollisionEvents(ev); }
console.log("disable box body"); b.setEnabled(false); for (let i=0;i<3;i++){ w.step(eq); eq.drainCollisionEvents(ev);} 
console.log("enable"); b.setEnabled(true); b.setTranslation({x:0.625,y:2.6},true); for (let i=0;i<3;i++){ w.step(eq); eq.drainCollisionEvents(ev);} 
console.log("remove box body"); w.removeRigidBody(b); for (let i=0;i<3;i++){ w.step(eq); eq.drainCollisionEvents(ev);} 
console.log("sleeping?", floor.isSleeping(), k.isSleeping());
const heh = w.createRigidBody(R.RigidBodyDesc.dynamic()); console.log(typeof heh.rawSet, typeof heh.rawSet.rbSetLinvel, typeof R.VectorOps.intoRaw);
const raw = R.VectorOps.intoRaw({x:1,y:2}); console.log(Object.getOwnPropertyNames(Object.getPrototypeOf(raw)));
raw.x = 3; raw.y = -4; heh.rawSet.rbSetLinvel(heh.handle, raw, true); console.log(heh.linvel());

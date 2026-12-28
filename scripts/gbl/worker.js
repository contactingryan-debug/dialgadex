import {createPlanner} from './planner.js?v=42cf711db5d1';

const plan = createPlanner();
self.onmessage = ({data:{request, snapshot, settings}}) => {
    try {
        self.postMessage({request, result:plan(snapshot, settings)});
    } catch {
        self.postMessage({request, error:true});
    }
};

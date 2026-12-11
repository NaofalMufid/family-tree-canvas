// ============================================================================
// FAMILY RELATIONSHIP RULES
// Pure functions over (nodes, edges). They never read appState or the DOM, so
// they can be called with any candidate tree, including one not yet applied.
// ============================================================================
const FamilyRules = (() => {
    const VALID_GENDERS = ['male', 'female'];
    const MAX_PARENTS = 2;
    const MAX_ACTIVE_SPOUSES = { male: 4, female: 1 };
    const SPOUSE_STATUSES = ['married', 'divorced', 'widowed'];

    const translate = (key, params) => (typeof t === 'function' ? t(key, params) : key);

    function isValidGender(gender) {
        return VALID_GENDERS.includes(gender);
    }

    function oppositeGender(gender) {
        if (gender === 'male') return 'female';
        if (gender === 'female') return 'male';
        return '';
    }

    // Status of a spouse edge; a missing or unknown status reads as 'married'.
    function getSpouseStatus(edge) {
        return SPOUSE_STATUSES.includes(edge.status) ? edge.status : 'married';
    }

    // Only married spouses count toward the active-spouse limits.
    function isActiveSpouseEdge(edge) {
        return getSpouseStatus(edge) === 'married';
    }

    function findNode(nodes, id) {
        return nodes.find(n => n.id === id) || null;
    }

    function nameOf(nodes, id) {
        const node = findNode(nodes, id);
        return (node && node.name && node.name.trim()) || translate('node.untitled');
    }

    function genderOf(nodes, id) {
        const node = findNode(nodes, id);
        return node && isValidGender(node.gender) ? node.gender : '';
    }

    function ok(extra = {}) {
        return { ok: true, ...extra };
    }

    function fail(code, nodeIds, message) {
        return { ok: false, code, nodeIds, message };
    }

    function unique(ids) {
        return Array.from(new Set(ids));
    }

    // Unique parent ids of a node (sources of parent-child edges pointing at it).
    function getParents(nodes, edges, id) {
        return unique(edges
            .filter(e => e.type === 'parent-child' && e.target === id && e.source !== id)
            .map(e => e.source));
    }

    // Unique child ids of a node.
    function getChildren(nodes, edges, id) {
        return unique(edges
            .filter(e => e.type === 'parent-child' && e.source === id && e.target !== id)
            .map(e => e.target));
    }

    // Spouse edges touching a node; with activeOnly, only married ones.
    function getSpouseEdges(nodes, edges, id, { activeOnly = false } = {}) {
        return edges.filter(e => e.type === 'spouse'
            && (e.source === id || e.target === id)
            && e.source !== e.target
            && (!activeOnly || isActiveSpouseEdge(e)));
    }

    function spouseIdOf(edge, id) {
        return edge.source === id ? edge.target : edge.source;
    }

    function countActiveSpouses(nodes, edges, id) {
        return unique(getSpouseEdges(nodes, edges, id, { activeOnly: true }).map(e => spouseIdOf(e, id))).length;
    }

    function spouseLimitFailure(nodes, id, gender, count, { reached }) {
        const limit = MAX_ACTIVE_SPOUSES[gender];
        const base = gender === 'female' ? 'rules.femaleSpouseLimit' : 'rules.maleSpouseLimit';
        const code = gender === 'female' ? 'FEMALE_SPOUSE_LIMIT' : 'MALE_SPOUSE_LIMIT';
        const key = reached ? `${base}Reached` : `${base}Exceeded`;
        return fail(code, [id], translate(key, { name: nameOf(nodes, id), count, limit }));
    }

    // Whether one more parent can be linked to a node. On success, `gender` is
    // the gender the new parent must have: the father when there is no parent
    // yet, otherwise the opposite of the existing parent, whose gender must be set.
    function canAddParent(nodes, edges, id) {
        if (!findNode(nodes, id)) return fail('NODE_NOT_FOUND', [id], translate('rules.nodeNotFound'));
        const parents = getParents(nodes, edges, id);
        if (parents.length >= MAX_PARENTS) {
            return fail('PARENT_LIMIT', [id, ...parents], translate('rules.parentLimitReached', { name: nameOf(nodes, id) }));
        }
        if (parents.length === 0) return ok({ gender: 'male' });
        const existingGender = genderOf(nodes, parents[0]);
        if (!existingGender) {
            return fail('PARENT_GENDER_REQUIRED', [id, parents[0]], translate('rules.parentGenderRequired', { name: nameOf(nodes, parents[0]) }));
        }
        return ok({ gender: oppositeGender(existingGender) });
    }

    // Whether `targetId` can be reached from `startId` by following parent-to-child edges.
    function isDescendant(nodes, edges, startId, targetId) {
        const seen = new Set([startId]);
        const queue = [startId];
        while (queue.length > 0) {
            const current = queue.shift();
            for (const e of edges) {
                if (e.type !== 'parent-child' || e.source !== current || seen.has(e.target)) continue;
                if (e.target === targetId) return true;
                seen.add(e.target);
                queue.push(e.target);
            }
        }
        return false;
    }

    // Whether an existing person can be linked as a parent of `childId`: not the
    // child itself, not already a parent, within the two-parent limit, not the
    // same gender as the other parent, and not one of the child's descendants.
    function canLinkParent(nodes, edges, parentId, childId) {
        if (!findNode(nodes, parentId) || !findNode(nodes, childId)) {
            return fail('NODE_NOT_FOUND', [parentId, childId], translate('rules.nodeNotFound'));
        }
        if (parentId === childId) {
            return fail('SELF_RELATION', [childId], translate('rules.selfRelation', { name: nameOf(nodes, childId) }));
        }
        const parents = getParents(nodes, edges, childId);
        if (parents.includes(parentId)) {
            return fail('ALREADY_PARENT', [parentId, childId], translate('rules.alreadyParent', {
                parent: nameOf(nodes, parentId), child: nameOf(nodes, childId)
            }));
        }
        if (parents.length >= MAX_PARENTS) {
            return fail('PARENT_LIMIT', [childId, ...parents], translate('rules.parentLimitReached', { name: nameOf(nodes, childId) }));
        }
        const gender = genderOf(nodes, parentId);
        const clash = gender && parents.find(pid => genderOf(nodes, pid) === gender);
        if (clash) {
            return fail('PARENTS_SAME_GENDER', [childId, parentId, clash], translate('rules.parentsSameGender', {
                name: nameOf(nodes, childId),
                parents: `${nameOf(nodes, clash)} & ${nameOf(nodes, parentId)}`
            }));
        }
        if (isDescendant(nodes, edges, childId, parentId)) {
            return fail('PARENT_CYCLE', [parentId, childId], translate('rules.parentWouldCycle', {
                parent: nameOf(nodes, parentId), child: nameOf(nodes, childId)
            }));
        }
        return ok();
    }

    // Whether a new married spouse can be added to a node. The node needs a
    // gender; on success, `gender` is the gender the new spouse must have.
    function canAddSpouse(nodes, edges, id) {
        if (!findNode(nodes, id)) return fail('NODE_NOT_FOUND', [id], translate('rules.nodeNotFound'));
        const gender = genderOf(nodes, id);
        if (!gender) {
            return fail('GENDER_REQUIRED', [id], translate('rules.genderRequired', { name: nameOf(nodes, id) }));
        }
        const count = countActiveSpouses(nodes, edges, id);
        if (count >= MAX_ACTIVE_SPOUSES[gender]) {
            return spouseLimitFailure(nodes, id, gender, count, { reached: true });
        }
        return ok({ gender: oppositeGender(gender) });
    }

    // Whether a spouse edge can take `status`. Becoming 'married' again must
    // leave both partners within their active-spouse limits.
    function canSetSpouseStatus(nodes, edges, edgeId, status) {
        const edge = edges.find(e => e.id === edgeId && e.type === 'spouse');
        if (!edge) return fail('EDGE_NOT_FOUND', [], translate('rules.edgeNotFound'));
        if (!SPOUSE_STATUSES.includes(status)) return fail('INVALID_STATUS', [edge.source, edge.target], translate('rules.invalidStatus'));
        if (status !== 'married' || isActiveSpouseEdge(edge)) return ok();

        for (const id of [edge.source, edge.target]) {
            const gender = genderOf(nodes, id);
            if (!gender) continue;
            const count = countActiveSpouses(nodes, edges, id);
            if (count >= MAX_ACTIVE_SPOUSES[gender]) {
                return spouseLimitFailure(nodes, id, gender, count, { reached: true });
            }
        }
        return ok();
    }

    // Whether a node's gender can become `gender` without breaking a spouse
    // or parent rule involving that node.
    function canSetGender(nodes, edges, id, gender) {
        if (!findNode(nodes, id)) return fail('NODE_NOT_FOUND', [id], translate('rules.nodeNotFound'));
        if (!isValidGender(gender)) return fail('INVALID_GENDER', [id], translate('rules.invalidGender'));

        for (const edge of getSpouseEdges(nodes, edges, id)) {
            const spouseId = spouseIdOf(edge, id);
            if (genderOf(nodes, spouseId) === gender) {
                return fail('SPOUSE_SAME_GENDER', [id, spouseId], translate('rules.spouseSameGender', {
                    a: nameOf(nodes, id), b: nameOf(nodes, spouseId)
                }));
            }
        }

        const activeCount = countActiveSpouses(nodes, edges, id);
        if (activeCount > MAX_ACTIVE_SPOUSES[gender]) {
            return spouseLimitFailure(nodes, id, gender, activeCount, { reached: false });
        }

        for (const childId of getChildren(nodes, edges, id)) {
            const otherParents = getParents(nodes, edges, childId).filter(pid => pid !== id);
            const clash = otherParents.find(pid => genderOf(nodes, pid) === gender);
            if (clash) {
                return fail('PARENTS_SAME_GENDER', [childId, id, clash], translate('rules.parentsSameGender', {
                    name: nameOf(nodes, childId),
                    parents: `${nameOf(nodes, id)} & ${nameOf(nodes, clash)}`
                }));
            }
        }

        return ok();
    }

    // Returns every parent-child cycle once, as an ordered list of node ids.
    function findParentCycles(nodes, edges) {
        const nodeIds = new Set(nodes.map(n => n.id));
        const adjacency = new Map();
        edges.forEach(e => {
            if (e.type !== 'parent-child' || e.source === e.target) return;
            if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) return;
            if (!adjacency.has(e.source)) adjacency.set(e.source, []);
            adjacency.get(e.source).push(e.target);
        });

        const state = new Map(); // undefined = unvisited, 1 = on stack, 2 = done
        const cycles = [];
        const seen = new Set();

        nodeIds.forEach(startId => {
            if (state.has(startId)) return;
            const path = [];
            const stack = [{ id: startId, next: 0 }];
            state.set(startId, 1);
            path.push(startId);

            while (stack.length > 0) {
                const frame = stack[stack.length - 1];
                const children = adjacency.get(frame.id) || [];
                if (frame.next < children.length) {
                    const childId = children[frame.next++];
                    const childState = state.get(childId);
                    if (childState === 1) {
                        const cycle = path.slice(path.indexOf(childId));
                        const key = [...cycle].sort().join('|');
                        if (!seen.has(key)) {
                            seen.add(key);
                            cycles.push(cycle);
                        }
                    } else if (childState === undefined) {
                        state.set(childId, 1);
                        path.push(childId);
                        stack.push({ id: childId, next: 0 });
                    }
                } else {
                    state.set(frame.id, 2);
                    path.pop();
                    stack.pop();
                }
            }
        });

        return cycles;
    }

    // Checks the whole tree and returns a list of { code, nodeIds, message }.
    // Gender-dependent rules skip nodes whose gender is unset.
    function validateTree(nodes, edges) {
        const issues = [];
        const add = (code, nodeIds, key, params) => issues.push({ code, nodeIds, message: translate(key, params) });
        const nodeIds = new Set(nodes.map(n => n.id));
        const liveEdges = edges.filter(e => nodeIds.has(e.source) && nodeIds.has(e.target));

        liveEdges.forEach(e => {
            if ((e.type === 'spouse' || e.type === 'parent-child') && e.source === e.target) {
                add('SELF_RELATION', [e.source], 'rules.selfRelation', { name: nameOf(nodes, e.source) });
            }
        });

        const spousePairCounts = new Map();
        liveEdges.forEach(e => {
            if (e.type !== 'spouse' || e.source === e.target) return;
            const key = [e.source, e.target].sort().join('|');
            spousePairCounts.set(key, (spousePairCounts.get(key) || 0) + 1);
        });
        spousePairCounts.forEach((count, key) => {
            if (count < 2) return;
            const [a, b] = key.split('|');
            add('DUPLICATE_SPOUSE', [a, b], 'rules.duplicateSpouse', { a: nameOf(nodes, a), b: nameOf(nodes, b) });
        });

        nodes.forEach(node => {
            const parents = getParents(nodes, liveEdges, node.id);
            if (parents.length > MAX_PARENTS) {
                add('TOO_MANY_PARENTS', [node.id, ...parents], 'rules.tooManyParents', {
                    name: nameOf(nodes, node.id), count: parents.length
                });
            } else if (parents.length === 2) {
                const [g1, g2] = parents.map(pid => genderOf(nodes, pid));
                if (g1 && g2 && g1 === g2) {
                    add('PARENTS_SAME_GENDER', [node.id, ...parents], 'rules.parentsSameGender', {
                        name: nameOf(nodes, node.id),
                        parents: parents.map(pid => nameOf(nodes, pid)).join(' & ')
                    });
                }
            }
        });

        spousePairCounts.forEach((count, key) => {
            const [a, b] = key.split('|');
            const ga = genderOf(nodes, a);
            const gb = genderOf(nodes, b);
            if (ga && gb && ga === gb) {
                add('SPOUSE_SAME_GENDER', [a, b], 'rules.spouseSameGender', { a: nameOf(nodes, a), b: nameOf(nodes, b) });
            }
        });

        nodes.forEach(node => {
            const gender = genderOf(nodes, node.id);
            if (!gender) return;
            const count = countActiveSpouses(nodes, liveEdges, node.id);
            if (count > MAX_ACTIVE_SPOUSES[gender]) {
                issues.push(spouseLimitFailure(nodes, node.id, gender, count, { reached: false }));
            }
        });

        findParentCycles(nodes, liveEdges).forEach(cycle => {
            add('PARENT_CYCLE', cycle, 'rules.parentCycle', {
                names: [...cycle, cycle[0]].map(id => nameOf(nodes, id)).join(' → ')
            });
        });

        return issues.map(({ code, nodeIds: ids, message }) => ({ code, nodeIds: ids, message }));
    }

    return {
        VALID_GENDERS,
        MAX_PARENTS,
        MAX_ACTIVE_SPOUSES,
        SPOUSE_STATUSES,
        isValidGender,
        oppositeGender,
        getSpouseStatus,
        isActiveSpouseEdge,
        getParents,
        getChildren,
        getSpouseEdges,
        canAddParent,
        canLinkParent,
        isDescendant,
        canAddSpouse,
        canSetSpouseStatus,
        canSetGender,
        validateTree
    };
})();

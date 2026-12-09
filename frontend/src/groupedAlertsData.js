// WF21 – Grouped Recurring Alerts
// These are additional sample members only.
// Existing alertsData.js records remain unchanged.

export const groupedAlertGroups = [
    {
      id: 'GROUP-WINDOWS-UPDATE',
      signature: 'ET INFO Windows Update',
      label: 'Windows Update',
      approvedAt: '04 Dec 2026, 08:10',
      effectiveAt: '06 Dec 2026, 09:50',
    },
    {
      id: 'GROUP-TLS-SELF-SIGNED',
      signature: 'ET POLICY TLS self-signed cert',
      label: 'TLS self-signed certificate',
      approvedAt: '04 Dec 2026, 08:30',
      effectiveAt: '06 Dec 2026, 09:50',
    },
  ];
  
  // Additional synthetic members for the WF21 demonstration.
  // Severity 1 alerts are intentionally not included.
  export const groupedAlertMembers = [
    {
      id: 'A-10584',
      groupId: 'GROUP-WINDOWS-UPDATE',
      assignedTo: 'analyst_a',
      priority: 31,
      baseScore: 38,
      version2: 31,
      severity: '3 – Low',
      category: 'Misc Activity',
      classification: '',
      signature: 'ET INFO Windows Update',
      source: '192.168.10.15:49815',
      destination: '13.107.4.50:443',
      time: '15:18',
      date: '03 Jul',
      status: 'Unreviewed',
      change: '',
      spark: 'down',
    },
    {
      id: 'A-10545',
      groupId: 'GROUP-TLS-SELF-SIGNED',
      assignedTo: 'analyst_b',
      priority: 42,
      baseScore: 39,
      version2: 42,
      severity: '3 – Low',
      category: 'Policy Violation',
      classification: '',
      signature: 'ET POLICY TLS self-signed cert',
      source: '192.168.10.52:443',
      destination: '192.168.10.3:49830',
      time: '13:22',
      date: '03 Jul',
      status: 'Unreviewed',
      change: '',
      spark: 'zig2',
    },
  ];
  
  export function getGroupedAlertById(id) {
    return groupedAlertMembers.find(alert => alert.id === id) || null;
  }
  
  export function getGroupById(id) {
    return groupedAlertGroups.find(group => group.id === id) || null;
  }
  

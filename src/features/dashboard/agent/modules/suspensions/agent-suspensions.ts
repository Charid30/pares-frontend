// src/features/dashboard/agent/modules/suspensions/agent-suspensions.ts
// Agent — suspensions / annulations de stage (écran commun : shared/components/suspensions-gestion).
// Les agents RH (lecture globale) décident ; les agents des directions consultent leurs dossiers.
import { Component } from '@angular/core';
import { SuspensionsGestion } from '../../../../../shared/components/suspensions-gestion/suspensions-gestion';

@Component({
  selector: 'app-agent-suspensions',
  standalone: true,
  imports: [SuspensionsGestion],
  template: '<div class="p-4 sm:p-6 max-w-7xl mx-auto"><app-suspensions-gestion /></div>',
})
export class AgentSuspensions {}

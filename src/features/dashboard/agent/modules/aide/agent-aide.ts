// Agent — aides sociales (écran commun : shared/components/demandes-gestion).
import { Component } from '@angular/core';
import { DemandesGestion } from '../../../../../shared/components/demandes-gestion/demandes-gestion';

@Component({
  selector: 'app-agent-aide',
  standalone: true,
  imports: [DemandesGestion],
  template: '<app-demandes-gestion module="AIDE" espace="agent" />',
})
export class AgentAide {}

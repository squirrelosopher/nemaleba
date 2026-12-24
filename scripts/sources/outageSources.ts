import { BvkBeogradSource } from './bvkBeograd';
import { EpsDistribucijaSource } from './epsDistribucija';
import { JedinstvoKladovoSource } from './jedinstvoKladovo';
import { JkpGornjiMilanovacSource } from './jkpGornjiMilanovac';
import { NaissusNisSource } from './naissusNis';
import { VikNoviSadSource } from './vikNoviSad';
import { VodovodBorSource } from './vodovodBor';
import { VodovodCacakSource } from './vodovodCacak';
import { VodovodIndjijaSource } from './vodovodIndjija';
import { VodovodKrusevacSource } from './vodovodKrusevac';
import { VodovodLeskovacSource } from './vodovodLeskovac';
import { VodovodPancevoSource } from './vodovodPancevo';
import { VodovodPozarevacSource } from './vodovodPozarevac';
import { VodovodRumaSource } from './vodovodRuma';
import { VodovodSremskaMitrovicaSource } from './vodovodSremskaMitrovica';
import { VodovodUziceSource } from './vodovodUzice';
import { VikKragujevacSource } from './vikKragujevac';
import { VikZrenjaninSource } from './vikZrenjanin';
import { VodovodValjevoSource } from './vodovodValjevo';
import { VodovodVranjeSource } from './vodovodVranje';
import type { OutageSource } from './OutageSource';

export const SOURCES: OutageSource[] = [
  new EpsDistribucijaSource(),
  new VikKragujevacSource(),
  new BvkBeogradSource(),
  new VikNoviSadSource(),
  new NaissusNisSource(),
  new VodovodPancevoSource(),
  new VodovodSremskaMitrovicaSource(),
  new VodovodRumaSource(),
  new VodovodIndjijaSource(),
  new VodovodBorSource(),
  new JkpGornjiMilanovacSource(),
  new VikZrenjaninSource(),
  new VodovodValjevoSource(),
  new VodovodVranjeSource(),
  new VodovodLeskovacSource(),
  new VodovodPozarevacSource(),
  new JedinstvoKladovoSource(),
  new VodovodCacakSource(),
  new VodovodKrusevacSource(),
  new VodovodUziceSource()
];

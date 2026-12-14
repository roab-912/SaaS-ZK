import { validateRoyaltyCircuit } from '../../shared/royalties-circuit.mjs';
import { ROYALTY_DOMAIN } from '../../shared/royalties.mjs';
import { contextField } from '../../shared/proof.mjs';

const dayNumber = (value) => Number(value.replaceAll('-', ''));

export function royaltyNoirSource(rawCircuit, hash) {
  const circuit = validateRoyaltyCircuit(rawCircuit);
  const config = circuit.royalties;
  const capacity = config.capacity;
  const signed = config.sourceMode === 'signed';
  const maxTotal = capacity * 1000000000000;
  return `fn poseidon_hash<let N: u32>(input: [Field;N]) -> Field {
 let mut state: [Field;4]=[0,0,0,(N as Field)*18446744073709551616];
 for block in 0..((N+2)/3) {
  for lane in 0..3 {let index=block*3+lane; if index<N {state[lane]=state[lane]+input[index];}}
  state=std::hash::poseidon2_permutation(state,4);
 }
 state[0]
}
fn valid_date(v: u32) {
 assert((v>=19000101)&(v<=21991231));
 let y=v/10000; let m=(v/100)%100; let d=v%100;
 assert((m>=1)&(m<=12));
 let leap=(y%4==0)&((y%100!=0)|(y%400==0));
 let days=if m==2 {if leap {29} else {28}} else if (m==4)|(m==6)|(m==9)|(m==11) {30} else {31};
 assert((d>=1)&(d<=days));
}
fn main(context: pub Field,result: pub bool,
 in_0: pub u32,in_1: pub u32,in_2: pub u32,in_3: pub u32,
 in_4: pub u32,in_5: pub u32,in_6: pub bool,in_7: pub bool,
 commitment: pub Field,company_hash: pub Field,blinding: Field,
 rows: [[u64;3];${capacity}],metadata: [[Field;4];${capacity}]) {
 assert(context==${contextField(hash)}); assert(result);
 valid_date(in_0); valid_date(in_1); assert(in_0<=in_1);
 assert(in_0==${dayNumber(config.periodStart)}); assert(in_1==${dayNumber(config.periodEnd)});
 assert(in_2<=${capacity}); assert(in_3<=${capacity}); assert(in_2<=in_3);
 assert(in_4==${config.rateBps}); assert(in_4<=10000);
 ${signed ? '' : 'assert(in_3>0);'}
 assert(in_7==${signed});
 assert((commitment!=0)&(company_hash!=0)&(blinding!=0));
 let mut chain=poseidon_hash([${ROYALTY_DOMAIN},company_hash,in_0 as Field,in_1 as Field,in_3 as Field,blinding]);
 let mut sales: u64=0; let mut credits: u64=0; let mut documents: u32=0;
 for i in 0..${capacity} {
  let row=rows[i]; let meta=metadata[i];
  if i<in_3 {
   valid_date(row[0] as u32); assert((row[0]>=in_0 as u64)&(row[0]<=in_1 as u64));
   assert(row[1]<=1); assert((row[2]<=1000000000000)&(meta[0]!=0)&(meta[1]!=0)&(meta[2]!=0));
   if row[1]==1 {assert((meta[3]!=0)&(meta[3]!=meta[0]));} else {assert(meta[3]==0);}
   let mut first_document=true;
   for j in 0..i {
    if j<in_3 {
     let prior=rows[j]; let prior_meta=metadata[j];
     if prior_meta[0]==meta[0] {
      assert((prior[0]==row[0])&(prior[1]==row[1])&(prior_meta[3]==meta[3]));
      assert(prior_meta[1]!=meta[1]);
      first_document=false;
     }
    }
   }
   if row[1]==1 {
    let mut reference_found=false; let mut product_found=false;
    for j in 0..${capacity} {
     if j<in_3 {
      let candidate=rows[j]; let candidate_meta=metadata[j];
      if candidate_meta[0]==meta[3] {
       reference_found=true;
       if candidate_meta[2]==meta[2] {assert(candidate[1]==0); product_found=true;}
      }
     }
    }
    if reference_found {assert(product_found);}
   }
   if first_document {documents=documents+1;}
   if meta[2]==${config.productHash} {
    if row[1]==1 {credits=credits+row[2];} else {sales=sales+row[2];}
   }
   let leaf=poseidon_hash([meta[0],meta[1],meta[2],meta[3],row[0] as Field,row[1] as Field,row[2] as Field]);
   chain=poseidon_hash([chain,leaf,(i+1) as Field]);
  } else {
   for j in 0..3 {assert(row[j]==0);}
   for j in 0..4 {assert(meta[j]==0);}
  }
 }
 assert(documents==in_2);
 assert((sales<=${maxTotal})&(credits<=${maxTotal}));
 let negative=credits>sales;
 let base=if negative {credits-sales} else {sales-credits};
 let scaled=base*(in_4 as u64)+5000;
 assert(scaled<=18446744073709551615);
 let amount=scaled/10000;
 assert(amount<=${4294967295});
 assert((in_5 as u64)==amount);
 assert(in_6==(negative&(amount!=0)));
 assert(chain==commitment);
}`;
}
